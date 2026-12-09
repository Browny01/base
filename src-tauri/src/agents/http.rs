//! The Agent API: a small HTTP/1.1 server, off by default (Settings → Agents).
//!
//! Every request passes the Host/Origin checks; requests that aren't from this
//! machine need the bearer token. Bodies are size-capped, connections are
//! capped, and request bodies and tokens are never logged.

use super::guard;
use super::hub::Hub;
use super::mcp;
use super::model::{valid_agent, valid_id, NewPost, Source};
use super::store::YOU;

use futures_util::stream;
use http_body_util::{combinators::BoxBody, BodyExt, Full, Limited, StreamBody};
use hyper::body::{Bytes, Frame, Incoming};
use hyper::header::{HeaderValue, CACHE_CONTROL, CONTENT_TYPE};
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde_json::{json, Value};
use std::convert::Infallible;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::{watch, Semaphore};

const MAX_BODY: usize = 64 * 1024;
/// Posts may carry up to four 2 MB screenshots as base64.
const MAX_POST_BODY: usize = 12 * 1024 * 1024;
const MAX_CONNECTIONS: usize = 64;
const SSE_PING: Duration = Duration::from_secs(25);

type Body = BoxBody<Bytes, Infallible>;

pub struct ServerHandle {
    pub addr: SocketAddr,
    shutdown: watch::Sender<bool>,
}

impl ServerHandle {
    pub fn stop(&self) {
        let _ = self.shutdown.send(true);
    }
}

pub async fn start(hub: Arc<Hub>, bind: IpAddr, port: u16) -> Result<ServerHandle, String> {
    let listener = TcpListener::bind((bind, port)).await.map_err(|e| format!("couldn't listen on {bind}:{port}: {e}"))?;
    let addr = listener.local_addr().map_err(|e| e.to_string())?;
    let (tx, rx) = watch::channel(false);
    tauri::async_runtime::spawn(accept_loop(listener, hub, rx));
    Ok(ServerHandle { addr, shutdown: tx })
}

async fn accept_loop(listener: TcpListener, hub: Arc<Hub>, mut shutdown: watch::Receiver<bool>) {
    let limit = Arc::new(Semaphore::new(MAX_CONNECTIONS));
    loop {
        let (stream, peer) = tokio::select! {
            r = listener.accept() => match r { Ok(x) => x, Err(_) => continue },
            _ = shutdown.changed() => return,
        };
        let Ok(permit) = limit.clone().try_acquire_owned() else { continue };
        let (hub, stop) = (hub.clone(), shutdown.clone());
        tauri::async_runtime::spawn(async move {
            let service = hyper::service::service_fn(move |req| {
                let (hub, stop) = (hub.clone(), stop.clone());
                async move { Ok::<_, Infallible>(handle(req, peer, hub, stop).await) }
            });
            let conn = hyper::server::conn::http1::Builder::new()
                .timer(TokioTimer::new())
                .header_read_timeout(Duration::from_secs(10))
                .max_buf_size(64 * 1024)
                .serve_connection(TokioIo::new(stream), service);
            let _ = conn.await;
            drop(permit);
        });
    }
}

fn respond(status: StatusCode, content_type: &str, body: impl Into<Bytes>) -> Response<Body> {
    let mut res = Response::new(Full::new(body.into()).boxed());
    *res.status_mut() = status;
    let h = res.headers_mut();
    h.insert(CONTENT_TYPE, HeaderValue::from_str(content_type).unwrap_or(HeaderValue::from_static("text/plain")));
    h.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    h.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    res
}

fn json_res(status: StatusCode, v: &Value) -> Response<Body> {
    respond(status, "application/json", v.to_string())
}

fn error(status: StatusCode, message: &str) -> Response<Body> {
    json_res(status, &json!({ "error": message }))
}

fn query_param(req: &Request<Incoming>, key: &str) -> Option<String> {
    let q = req.uri().query()?;
    reqwest::Url::parse(&format!("http://x/?{q}")).ok()?.query_pairs().find(|(k, _)| k == key).map(|(_, v)| v.into_owned())
}

async fn read_json(req: Request<Incoming>, limit: usize) -> Result<Value, Box<Response<Body>>> {
    let is_json = req.headers().get(CONTENT_TYPE).and_then(|v| v.to_str().ok()).is_some_and(|v| v.starts_with("application/json"));
    if !is_json {
        return Err(Box::new(error(StatusCode::UNSUPPORTED_MEDIA_TYPE, "Send JSON with Content-Type: application/json.")));
    }
    let bytes = Limited::new(req.into_body(), limit)
        .collect()
        .await
        .map_err(|_| Box::new(error(StatusCode::PAYLOAD_TOO_LARGE, "Request body is too large.")))?
        .to_bytes();
    serde_json::from_slice(&bytes).map_err(|_| Box::new(error(StatusCode::BAD_REQUEST, "Body is not valid JSON.")))
}

fn base_url(req: &Request<Incoming>) -> String {
    let host = req.headers().get(hyper::header::HOST).and_then(|v| v.to_str().ok()).unwrap_or("127.0.0.1");
    let https = req.headers().get("x-forwarded-proto").and_then(|v| v.to_str().ok()) == Some("https");
    format!("{}://{host}", if https { "https" } else { "http" })
}

pub async fn handle(req: Request<Incoming>, peer: SocketAddr, hub: Arc<Hub>, stop: watch::Receiver<bool>) -> Response<Body> {
    if let Some(why) = guard::reject_cross_site(req.headers()) {
        return error(StatusCode::FORBIDDEN, why);
    }
    let remote = guard::is_remote(peer, req.headers());
    let path = req.uri().path().to_string();
    if req.method() == Method::GET && path == "/llms.txt" {
        return respond(StatusCode::OK, "text/plain; charset=utf-8", mcp::llms_txt(&base_url(&req), remote));
    }
    if remote {
        let token = match hub.with_secrets(|s| s.api_token()) {
            Ok(t) => t,
            Err(_) => return error(StatusCode::SERVICE_UNAVAILABLE, "Token store unavailable."),
        };
        if !guard::bearer_ok(req.headers(), &token) {
            let mut res = error(StatusCode::UNAUTHORIZED, "A bearer token is required from other machines.");
            res.headers_mut().insert("www-authenticate", HeaderValue::from_static("Bearer"));
            return res;
        }
    }
    let segments: Vec<&str> = path.trim_matches('/').split('/').collect();
    match (req.method().clone(), segments.as_slice()) {
        (Method::POST, ["mcp"]) => match read_json(req, MAX_POST_BODY).await {
            Ok(v) => match mcp::handle(&hub, v.to_string().as_bytes()).await {
                Some(r) => json_res(StatusCode::OK, &r),
                None => respond(StatusCode::ACCEPTED, "application/json", ""),
            },
            Err(res) => *res,
        },
        (_, ["mcp"]) => {
            let mut res = error(StatusCode::METHOD_NOT_ALLOWED, "This MCP endpoint is stateless: POST JSON-RPC messages.");
            res.headers_mut().insert("allow", HeaderValue::from_static("POST"));
            res
        }
        (Method::GET, ["api", "board"]) => match hub.board(false) {
            Ok(b) => json_res(StatusCode::OK, &json!(b)),
            Err(e) => error(StatusCode::INTERNAL_SERVER_ERROR, &e),
        },
        (Method::POST, ["api", "posts"]) => {
            let v = match read_json(req, MAX_POST_BODY).await {
                Ok(v) => v,
                Err(res) => return *res,
            };
            let input: NewPost = match serde_json::from_value(v) {
                Ok(p) => p,
                Err(_) => return error(StatusCode::BAD_REQUEST, "Body doesn't match the post format (see /llms.txt)."),
            };
            match hub.post(&input, Source::Http) {
                Ok(p) => json_res(StatusCode::CREATED, &json!({ "post": p })),
                Err(e) => error(StatusCode::UNPROCESSABLE_ENTITY, &e),
            }
        }
        (Method::POST, ["api", "posts", id, "replies"]) => {
            let Ok(id) = valid_id(id).map(String::from) else { return error(StatusCode::NOT_FOUND, "No such post.") };
            let v = match read_json(req, MAX_BODY).await {
                Ok(v) => v,
                Err(res) => return *res,
            };
            let author = match v.get("author").and_then(Value::as_str).map(valid_agent).transpose() {
                Ok(a) => a.unwrap_or_else(|| "agent".into()),
                Err(e) => return error(StatusCode::UNPROCESSABLE_ENTITY, &e),
            };
            // Another Base answering on the person's behalf signs as "you".
            let source = if author == YOU { Source::Human } else { Source::Http };
            let message = v.get("message").and_then(Value::as_str).unwrap_or("");
            let resolve = v.get("resolve").and_then(Value::as_bool).unwrap_or(false);
            match hub.reply(&id, &author, source, message, resolve) {
                Ok(p) => json_res(StatusCode::OK, &json!({ "post": p })),
                Err(e) if e == "post not found" => error(StatusCode::NOT_FOUND, "No such post."),
                Err(e) => error(StatusCode::UNPROCESSABLE_ENTITY, &e),
            }
        }
        (Method::GET, ["api", "inbox"]) => {
            let Some(agent) = query_param(&req, "for").and_then(|a| valid_agent(&a).ok()) else {
                return error(StatusCode::BAD_REQUEST, "Pass ?for=<agent name>.");
            };
            match hub.take_inbox(&agent) {
                Ok(events) if events.is_empty() => respond(StatusCode::NO_CONTENT, "application/json", ""),
                Ok(events) => json_res(StatusCode::OK, &json!({ "events": events })),
                Err(e) => error(StatusCode::INTERNAL_SERVER_ERROR, &e),
            }
        }
        (Method::GET, ["api", "events"]) => sse(&req, hub, stop),
        _ => error(StatusCode::NOT_FOUND, "Not found. See /llms.txt."),
    }
}

/// Server-sent events for one agent (or all with no `for`). Resumes after `Last-Event-ID`.
fn sse(req: &Request<Incoming>, hub: Arc<Hub>, stop: watch::Receiver<bool>) -> Response<Body> {
    let agent = match query_param(req, "for").map(|a| valid_agent(&a)).transpose() {
        Ok(a) => a,
        Err(e) => return error(StatusCode::BAD_REQUEST, &e),
    };
    let resume = req.headers().get("last-event-id").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<i64>().ok());
    let start = match resume {
        Some(seq) => seq,
        None => hub.with_store(|s| s.last_seq()).unwrap_or(0),
    };
    struct State {
        hub: Arc<Hub>,
        rx: watch::Receiver<u64>,
        stop: watch::Receiver<bool>,
        agent: Option<String>,
        last: i64,
        opened: bool,
    }
    let state = State { rx: hub.subscribe(), hub, stop, agent, last: start, opened: false };
    let events = stream::unfold(state, |mut st| async move {
        if !st.opened {
            st.opened = true;
            return Some((Ok(Frame::data(Bytes::from_static(b"retry: 3000\n\n"))), st));
        }
        loop {
            if *st.stop.borrow() {
                return None;
            }
            let batch = st.hub.with_store(|s| s.events_after(st.agent.as_deref(), st.last, 50)).unwrap_or_default();
            if !batch.is_empty() {
                let mut out = String::new();
                for e in &batch {
                    out += &format!("id: {}\nevent: {}\ndata: {}\n\n", e.seq, e.kind, json!(e));
                }
                st.last = batch.last().map_or(st.last, |e| e.seq);
                return Some((Ok(Frame::data(Bytes::from(out))), st));
            }
            tokio::select! {
                r = st.rx.changed() => if r.is_err() { return None },
                _ = st.stop.changed() => return None,
                _ = tokio::time::sleep(SSE_PING) => return Some((Ok(Frame::data(Bytes::from_static(b": ping\n\n"))), st)),
            }
        }
    });
    let mut res = Response::new(BodyExt::boxed(StreamBody::new(events)));
    let h = res.headers_mut();
    h.insert(CONTENT_TYPE, HeaderValue::from_static("text/event-stream"));
    h.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    h.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    res
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::hub::testing::hub;
    use std::net::Ipv4Addr;

    /// Minimal HTTP/1.1 client over a raw socket so tests control every header.
    async fn send(addr: SocketAddr, raw: String) -> (u16, String) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let mut s = tokio::net::TcpStream::connect(addr).await.unwrap();
        s.write_all(raw.as_bytes()).await.unwrap();
        let mut buf = Vec::new();
        let _ = tokio::time::timeout(Duration::from_secs(5), s.read_to_end(&mut buf)).await;
        let text = String::from_utf8_lossy(&buf).to_string();
        let status = text.split_whitespace().nth(1).and_then(|s| s.parse().ok()).unwrap_or(0);
        let body = text.split_once("\r\n\r\n").map(|(_, b)| b.to_string()).unwrap_or_default();
        (status, body)
    }

    fn get(path: &str, host: &str, extra: &str) -> String {
        format!("GET {path} HTTP/1.1\r\nHost: {host}\r\n{extra}Connection: close\r\n\r\n")
    }

    fn post(path: &str, host: &str, extra: &str, body: &str) -> String {
        format!("POST {path} HTTP/1.1\r\nHost: {host}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n{extra}Connection: close\r\n\r\n{body}", body.len())
    }

    async fn server() -> (Arc<Hub>, ServerHandle, tempfile::TempDir) {
        let (h, _p, d) = hub();
        let handle = start(h.clone(), IpAddr::V4(Ipv4Addr::LOCALHOST), 0).await.unwrap();
        (h, handle, d)
    }

    #[tokio::test]
    async fn serves_llms_txt_and_board_to_local_agents() {
        let (_h, s, _d) = server().await;
        let (status, body) = send(s.addr, get("/llms.txt", "127.0.0.1:3737", "")).await;
        assert_eq!(status, 200);
        assert!(body.contains("http://127.0.0.1:3737/mcp"));
        assert_eq!(send(s.addr, get("/api/board", "localhost:3737", "")).await.0, 200);
        assert_eq!(send(s.addr, get("/nope", "localhost", "")).await.0, 404);
        assert_eq!(send(s.addr, get("/mcp", "localhost", "")).await.0, 405);
        s.stop();
    }

    #[tokio::test]
    async fn refuses_untrusted_hosts_and_cross_site_requests() {
        let (_h, s, _d) = server().await;
        assert_eq!(send(s.addr, get("/api/board", "evil.example.com", "")).await.0, 403);
        assert_eq!(send(s.addr, get("/api/board", "127.0.0.1:3737", "Origin: https://evil.example.com\r\n")).await.0, 403);
        assert_eq!(send(s.addr, get("/api/board", "127.0.0.1:3737", "Sec-Fetch-Site: cross-site\r\n")).await.0, 403);
        assert_eq!(send(s.addr, get("/api/board", "127.0.0.1:3737", "Origin: http://127.0.0.1:3737\r\n")).await.0, 200);
        s.stop();
    }

    #[tokio::test]
    async fn proxied_or_tailnet_requests_need_the_token() {
        let (h, s, _d) = server().await;
        let token = h.with_secrets(|s| s.api_token()).unwrap();
        let ts = "Tailscale-User-Login: someone@example.com\r\n";
        assert_eq!(send(s.addr, get("/api/board", "box.tail1234.ts.net", ts)).await.0, 401);
        assert_eq!(send(s.addr, get("/api/board", "box.tail1234.ts.net", &format!("{ts}Authorization: Bearer wrong\r\n"))).await.0, 401);
        assert_eq!(send(s.addr, get("/api/board", "box.tail1234.ts.net", &format!("{ts}Authorization: Bearer {token}\r\n"))).await.0, 200);
        // llms.txt is readable (it holds no data) and tells remote agents about the token.
        assert!(send(s.addr, get("/llms.txt", "box.tail1234.ts.net", ts)).await.1.contains("Bearer <token>"));
        s.stop();
    }

    #[tokio::test]
    async fn posts_replies_and_inbox() {
        let (h, s, _d) = server().await;
        let (status, body) = send(s.addr, post("/api/posts", "127.0.0.1", "", r#"{"agent":"codex","message":"Ship?","state":"needs-you","choices":["yes","no"]}"#)).await;
        assert_eq!(status, 201, "{body}");
        let id = serde_json::from_str::<Value>(&body).unwrap()["post"]["id"].as_str().unwrap().to_string();
        assert_eq!(send(s.addr, get("/api/inbox?for=codex", "127.0.0.1", "")).await.0, 204);
        h.reply(&id, YOU, Source::Human, "yes", true).unwrap();
        let (status, body) = send(s.addr, get("/api/inbox?for=codex", "127.0.0.1", "")).await;
        assert_eq!(status, 200);
        assert!(body.contains("\"text\":\"yes\""));
        let (status, _) = send(s.addr, post(&format!("/api/posts/{id}/replies"), "127.0.0.1", "", r#"{"author":"codex","message":"thanks"}"#)).await;
        assert_eq!(status, 200);
        assert_eq!(send(s.addr, post("/api/posts/post_missing/replies", "127.0.0.1", "", r#"{"message":"x"}"#)).await.0, 404);
        s.stop();
    }

    #[tokio::test]
    async fn rejects_malformed_and_oversized_input() {
        let (_h, s, _d) = server().await;
        assert_eq!(send(s.addr, post("/api/posts", "127.0.0.1", "", "{not json")).await.0, 400);
        assert_eq!(send(s.addr, post("/api/posts", "127.0.0.1", "", r#"{"message":""}"#)).await.0, 422);
        assert_eq!(send(s.addr, post("/api/posts", "127.0.0.1", "", r#"{"message":"x","agent":"<b>"}"#)).await.0, 422);
        assert_eq!(send(s.addr, post("/api/posts", "127.0.0.1", "", r#"{"message":["x"]}"#)).await.0, 400);
        let form = "POST /api/posts HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: text/plain\r\nContent-Length: 2\r\nConnection: close\r\n\r\nhi".to_string();
        assert_eq!(send(s.addr, form).await.0, 415);
        let big = format!(r#"{{"message":"{}"}}"#, "x".repeat(MAX_BODY + 10));
        assert_eq!(send(s.addr, post("/api/posts/post_x/replies", "127.0.0.1", "", &big)).await.0, 413);
        assert_eq!(send(s.addr, get("/api/inbox", "127.0.0.1", "")).await.0, 400);
        assert_eq!(send(s.addr, post("/mcp", "127.0.0.1", "", "[1,2]")).await.0, 200);
        s.stop();
    }

    #[tokio::test]
    async fn mcp_over_http() {
        let (_h, s, _d) = server().await;
        let (status, body) = send(s.addr, post("/mcp", "127.0.0.1", "", r#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#)).await;
        assert_eq!(status, 200);
        assert!(body.contains("base_post"));
        assert_eq!(send(s.addr, post("/mcp", "127.0.0.1", "", r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#)).await.0, 202);
        s.stop();
    }

    #[tokio::test]
    async fn streams_events_for_an_agent() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let (h, s, _d) = server().await;
        let q = h.post(&NewPost { message: "q".into(), agent: Some("codex".into()), state: Some(crate::agents::model::WorkState::NeedsYou), ..Default::default() }, Source::Http).unwrap();
        let mut sock = tokio::net::TcpStream::connect(s.addr).await.unwrap();
        sock.write_all(get("/api/events?for=codex", "127.0.0.1", "").as_bytes()).await.unwrap();
        tokio::time::sleep(Duration::from_millis(100)).await;
        h.reply(&q.id, YOU, Source::Human, "yes", true).unwrap();
        let mut buf = vec![0u8; 4096];
        let mut got = String::new();
        let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
        while !got.contains("event: reply") && tokio::time::Instant::now() < deadline {
            if let Ok(Ok(n)) = tokio::time::timeout(Duration::from_millis(500), sock.read(&mut buf)).await {
                got += &String::from_utf8_lossy(&buf[..n]);
            }
        }
        assert!(got.contains("text/event-stream") && got.contains("event: reply"), "{got}");
        s.stop();
    }
}
