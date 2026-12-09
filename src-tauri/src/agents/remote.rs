//! Other machines on the tailnet running Base with the Agent API on.
//!
//! The first version polls: every 20 s each machine's `/api/board` is read
//! with its token. A machine that doesn't answer (asleep laptop, offline) is
//! shown quietly as "asleep"; only a reachable machine that refuses us is an
//! error. Answers to its questions are sent back to its replies endpoint.

use super::hub::{now_ms, Hub, MachineView, RemoteBoard};
use super::model::valid_id;
use super::outbound::{self, Purpose};
use super::store::{Machine, YOU};
use futures_util::StreamExt;
use serde_json::{json, Value};
use std::sync::Arc;

const MAX_BOARD: usize = 4 * 1024 * 1024;

fn token_key(id: &str) -> String {
    format!("machine:{id}")
}

/// Checks a machine URL the user typed and normalises it to `scheme://host[:port]`.
pub fn normalise_url(url: &str) -> Result<String, String> {
    let u = outbound::parse_url(url)?;
    let host = u.host_str().ok_or("URL has no host")?;
    Ok(match u.port() {
        Some(p) => format!("{}://{host}:{p}", u.scheme()),
        None => format!("{}://{host}", u.scheme()),
    })
}

pub fn add(hub: &Hub, name: &str, url: &str, token: &str) -> Result<Machine, String> {
    let url = normalise_url(url)?;
    let name = super::model::clean_text(name, 60);
    let name = if name.is_empty() { url.clone() } else { name };
    let m = hub.with_store(|s| s.add_machine(&name, &url, now_ms()))?;
    let token = token.trim();
    hub.with_secrets(|s| s.set(&token_key(&m.id), (!token.is_empty()).then(|| token.to_string())))?;
    hub.changed();
    Ok(m)
}

pub fn remove(hub: &Hub, id: &str) -> Result<(), String> {
    let id = valid_id(id)?;
    hub.with_store(|s| s.remove_machine(id))?;
    hub.with_secrets(|s| s.set(&token_key(id), None))?;
    hub.forget_remote(id);
    Ok(())
}

async fn request(hub: &Hub, m: &Machine, path: &str, body: Option<Value>) -> Result<reqwest::Response, String> {
    let u = outbound::parse_url(&format!("{}{path}", m.url))?;
    let client = outbound::client(&u, Purpose::Machine).await?;
    let token = hub.with_secrets(|s| Ok(s.get(&token_key(&m.id)).map(String::from)))?;
    let mut req = match body {
        Some(b) => client.post(u).header("content-type", "application/json").body(b.to_string()),
        None => client.get(u),
    };
    if let Some(t) = token {
        req = req.bearer_auth(t);
    }
    req.send().await.map_err(|e| if e.is_connect() || e.is_timeout() { "asleep".to_string() } else { "request failed".to_string() })
}

async fn read_capped(res: reqwest::Response) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut s = res.bytes_stream();
    while let Some(chunk) = s.next().await {
        out.extend_from_slice(&chunk.map_err(|_| "read failed".to_string())?);
        if out.len() > MAX_BOARD {
            return Err("board is too large".into());
        }
    }
    Ok(out)
}

/// Reads one machine's board and records how it went.
pub async fn poll(hub: &Hub, m: &Machine) {
    let (status, error, board) = match request(hub, m, "/api/board", None).await {
        Err(e) if e == "asleep" => ("asleep", None, None),
        Err(e) => ("error", Some(e), None),
        Ok(res) if res.status() == reqwest::StatusCode::UNAUTHORIZED => ("error", Some("token was refused".to_string()), None),
        Ok(res) if !res.status().is_success() => ("error", Some(format!("HTTP {}", res.status().as_u16())), None),
        Ok(res) => match read_capped(res).await.and_then(|b| parse_board(&b)) {
            Ok(board) => ("online", None, Some(board)),
            Err(e) => ("error", Some(e), None),
        },
    };
    let previous = hub.remote(&m.id);
    let online = status == "online";
    hub.set_remote(MachineView {
        id: m.id.clone(),
        name: m.name.clone(),
        url: m.url.clone(),
        status: status.into(),
        error,
        last_seen: if online { Some(now_ms()) } else { previous.as_ref().and_then(|p| p.last_seen) },
        // An asleep machine keeps showing what it had, greyed out by the UI.
        board: board.or_else(|| previous.and_then(|p| p.board).filter(|_| status == "asleep")),
    });
}

pub fn parse_board(bytes: &[u8]) -> Result<RemoteBoard, String> {
    let v: Value = serde_json::from_slice(bytes).map_err(|_| "board isn't JSON".to_string())?;
    let mut b: RemoteBoard = serde_json::from_value(v.clone()).map_err(|_| "board has an unexpected shape".to_string())?;
    b.threads = serde_json::from_value(v["t3"]["threads"].clone()).unwrap_or_default();
    b.needs_you.truncate(200);
    b.tasks.truncate(200);
    b.working.truncate(200);
    b.threads.truncate(200);
    Ok(b)
}

pub async fn poll_all(hub: &Arc<Hub>) {
    for m in hub.machines().unwrap_or_default() {
        poll(hub, &m).await;
    }
}

/// Answers a question on another machine, as the person.
pub async fn reply(hub: &Arc<Hub>, machine_id: &str, post_id: &str, message: &str) -> Result<(), String> {
    let (machine_id, post_id) = (valid_id(machine_id)?, valid_id(post_id)?);
    let message = super::model::valid_message(message)?;
    let m = hub.machines()?.into_iter().find(|m| m.id == machine_id).ok_or("machine not found")?;
    let res = request(hub, &m, &format!("/api/posts/{post_id}/replies"), Some(json!({ "author": YOU, "message": message, "resolve": true }))).await?;
    if !res.status().is_success() {
        return Err(format!("{} answered HTTP {}", m.name, res.status().as_u16()));
    }
    poll(hub, &m).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::hub::testing::hub;

    #[test]
    fn normalises_and_checks_urls() {
        assert_eq!(normalise_url("https://box.tail1234.ts.net:8443/some/path?x=1").unwrap(), "https://box.tail1234.ts.net:8443");
        assert!(normalise_url("ftp://box").is_err());
        assert!(normalise_url("https://me:pw@box").is_err());
    }

    #[test]
    fn tokens_go_to_the_secrets_file_not_the_database() {
        let (h, _p, dir) = hub();
        let m = add(&h, "laptop", "http://100.64.0.2:3737", "base_secret").unwrap();
        assert_eq!(h.with_secrets(|s| Ok(s.get(&token_key(&m.id)).map(String::from))).unwrap().as_deref(), Some("base_secret"));
        assert!(!serde_json::to_string(&h.machines().unwrap()).unwrap().contains("base_secret"));
        remove(&h, &m.id).unwrap();
        assert!(h.machines().unwrap().is_empty());
        assert!(!std::fs::read_to_string(dir.path().join("secrets.json")).unwrap().contains("base_secret"));
    }

    #[tokio::test]
    async fn unreachable_machines_show_as_asleep() {
        let (h, _p, _d) = hub();
        // A tailnet address nothing listens on: connect fails or times out.
        let m = add(&h, "laptop", "http://100.64.255.254:9", "").unwrap();
        poll(&h, &m).await;
        let b = h.board(true).unwrap();
        assert_eq!(b.machines[0].status, "asleep");
        assert!(b.machines[0].error.is_none());
    }

    #[test]
    fn parses_a_remote_board() {
        let b = parse_board(br#"{"machine":"laptop","needsYou":[],"tasks":[],"working":[],"t3":{"status":{"kind":"ok"},"threads":[],"workflowQuestions":[]}}"#).unwrap();
        assert_eq!(b.machine, "laptop");
        assert!(parse_board(b"nope").is_err());
    }
}
