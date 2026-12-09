//! Streamable HTTP MCP endpoint (`POST /mcp`, JSON responses, stateless) and
//! `/llms.txt`. Three tools: `base_read`, `base_post`, `base_reply`.

use super::hub::{Hub, Overlap};
use super::model::{valid_agent, valid_id, NewPost, Post, Source};
use super::store::AgentEvent;
use serde_json::{json, Value};
use std::fmt::Write as _;
use std::sync::Arc;
use std::time::Duration;

const PROTOCOLS: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_WAIT: u64 = 50;

pub const INSTRUCTIONS: &str = "Base is the human's agent board. Call base_read before you start (pass `for` with your agent name to collect answers and handoffs). \
Post short status updates with base_post as you work (state working → done), include repo, branch and touches (PR numbers like #12 and file paths) so overlaps with other agents can be flagged. \
When you need the human, post state needs-you (or blocked) with a one-line topic, optional choices (up to 9) and the one you recommend, then wait with wait_seconds or check base_read later. \
Use state todo for slow manual follow-ups that shouldn't interrupt them, and `to` to hand work to another agent. Never post secrets.";

pub fn llms_txt(base_url: &str, token_needed: bool) -> String {
    let auth = if token_needed { "\nSend `Authorization: Bearer <token>` on every request (the token is in Base → Settings → Agents).\n" } else { "" };
    format!(
        "# Base agent board\n\n{INSTRUCTIONS}\n{auth}\n\
## MCP\n\nStreamable HTTP endpoint: {base_url}/mcp (tools: base_read, base_post, base_reply)\n\n\
## HTTP\n\n\
- `GET {base_url}/api/board` — the board as JSON\n\
- `POST {base_url}/api/posts` — JSON body: message (required), agent, state (working|needs-you|blocked|todo|done|note), repo, branch, topic, to, threadId, choices[], recommended, multiSelect, details, touches[], images[{{dataBase64}}], callbackUrl, callbackSecret (whsec_…)\n\
- `POST {base_url}/api/posts/<id>/replies` — JSON body: message, author, resolve\n\
- `GET {base_url}/api/inbox?for=<agent>` — answers, handoffs and checked-off tasks for you; 204 when there are none\n\
- `GET {base_url}/api/events?for=<agent>` — the same as a server-sent event stream (resume with Last-Event-ID)\n\n\
## Example\n\n\
curl -s -X POST {base_url}/api/posts -H 'content-type: application/json' \\\n  -d '{{\"agent\":\"codex\",\"repo\":\"base\",\"state\":\"needs-you\",\"topic\":\"Backup retention\",\"message\":\"Keep 14 or 30 days of backups?\",\"choices\":[\"14 days\",\"30 days\"],\"recommended\":\"30 days\"}}'\n"
    )
}

fn tools() -> Value {
    let str_prop = |d: &str| json!({ "type": "string", "description": d });
    json!([
        {
            "name": "base_read",
            "description": "Read the board: answers and handoffs for you, open questions, active agents, running T3 threads and overlap warnings.",
            "inputSchema": { "type": "object", "properties": {
                "for": str_prop("Your agent name, to collect replies, handoffs and checked-off tasks addressed to you."),
                "repo": str_prop("Only show this repo."),
                "wait_seconds": { "type": "integer", "minimum": 0, "maximum": MAX_WAIT, "description": "With `for`: wait up to this long for something addressed to you." }
            } }
        },
        {
            "name": "base_post",
            "description": "Post a status update, a question for the human (needs-you/blocked, optional one-tap choices), a quiet todo, a finished result (done) or a handoff to another agent (to).",
            "inputSchema": { "type": "object", "required": ["message", "agent"], "properties": {
                "message": str_prop("What you did, are doing or need. Max 4000 characters."),
                "agent": str_prop("Your name, e.g. codex or claude-code."),
                "state": { "type": "string", "enum": ["working", "needs-you", "blocked", "todo", "done", "note"] },
                "repo": str_prop("Repository name."),
                "branch": str_prop("Git branch."),
                "topic": str_prop("One-line title, shown in alerts. No secrets."),
                "to": str_prop("Hand off to this agent."),
                "thread_id": str_prop("Your T3 thread id, so answers reach you there."),
                "choices": { "type": "array", "items": { "type": "string" }, "maxItems": 9 },
                "recommended": str_prop("The choice you would pick."),
                "multi_select": { "type": "boolean" },
                "details": str_prop("Longer context, shown on request."),
                "touches": { "type": "array", "items": { "type": "string" }, "description": "PR numbers (#12) and paths you are changing." },
                "images": { "type": "array", "maxItems": 4, "items": { "type": "object", "properties": { "data_base64": { "type": "string" } } }, "description": "Screenshots (PNG, JPEG, GIF, WebP; 2 MB each)." },
                "callback_url": str_prop("Called (POST) when the human answers."),
                "callback_secret": str_prop("Standard Webhooks secret (whsec_…) to sign callbacks."),
                "wait_seconds": { "type": "integer", "minimum": 0, "maximum": MAX_WAIT, "description": "For questions: wait up to this long for the answer." }
            } }
        },
        {
            "name": "base_reply",
            "description": "Reply to a post (for example a handoff addressed to you), optionally closing it.",
            "inputSchema": { "type": "object", "required": ["post_id", "message", "agent"], "properties": {
                "post_id": str_prop("The post to reply to."),
                "message": str_prop("Your reply."),
                "agent": str_prop("Your name."),
                "resolve": { "type": "boolean", "description": "Close the post." }
            } }
        }
    ])
}

fn rpc_error(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

/// Handles one JSON-RPC message. `None` means a notification (HTTP 202, no body).
pub async fn handle(hub: &Arc<Hub>, body: &[u8]) -> Option<Value> {
    let msg: Value = match serde_json::from_slice(body) {
        Ok(v) => v,
        Err(_) => return Some(rpc_error(Value::Null, -32700, "Parse error")),
    };
    if !msg.is_object() || msg.get("jsonrpc").and_then(Value::as_str) != Some("2.0") {
        return Some(rpc_error(Value::Null, -32600, "Invalid request (batches are not supported)"));
    }
    let id = msg.get("id").cloned()?;
    let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
    let params = msg.get("params").cloned().unwrap_or(Value::Null);
    let result = match method {
        "initialize" => {
            let asked = params.get("protocolVersion").and_then(Value::as_str).unwrap_or("");
            let version = PROTOCOLS.iter().find(|v| **v == asked).copied().unwrap_or(PROTOCOLS[0]);
            Ok(json!({
                "protocolVersion": version,
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "base", "version": env!("CARGO_PKG_VERSION") },
                "instructions": INSTRUCTIONS
            }))
        }
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tools() })),
        "tools/call" => {
            let name = params.get("name").and_then(Value::as_str).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            match call_tool(hub, name, &args).await {
                Ok(text) => Ok(json!({ "content": [{ "type": "text", "text": text }] })),
                Err(ToolError::Unknown) => Err((-32602, format!("Unknown tool: {}", name.chars().take(40).collect::<String>()))),
                Err(ToolError::Failed(e)) => Ok(json!({ "content": [{ "type": "text", "text": e }], "isError": true })),
            }
        }
        _ => Err((-32601, "Method not found".to_string())),
    };
    Some(match result {
        Ok(r) => json!({ "jsonrpc": "2.0", "id": id, "result": r }),
        Err((code, m)) => rpc_error(id, code, &m),
    })
}

enum ToolError {
    Unknown,
    Failed(String),
}

impl From<String> for ToolError {
    fn from(s: String) -> Self {
        Self::Failed(s)
    }
}

impl From<&str> for ToolError {
    fn from(s: &str) -> Self {
        Self::Failed(s.to_string())
    }
}

fn wait_of(args: &Value) -> Duration {
    Duration::from_secs(args.get("wait_seconds").and_then(Value::as_u64).unwrap_or(0).min(MAX_WAIT))
}

fn opt_str<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
}

async fn call_tool(hub: &Arc<Hub>, name: &str, args: &Value) -> Result<String, ToolError> {
    match name {
        "base_read" => Ok(read(hub, args).await?),
        "base_post" => Ok(post(hub, args).await?),
        "base_reply" => {
            let post_id = valid_id(opt_str(args, "post_id").ok_or("post_id is required")?)?.to_string();
            let agent = valid_agent(opt_str(args, "agent").ok_or("agent is required")?)?;
            let message = opt_str(args, "message").ok_or("message is required")?;
            let resolve = args.get("resolve").and_then(Value::as_bool).unwrap_or(false);
            let p = hub.reply(&post_id, &agent, Source::Mcp, message, resolve)?;
            Ok(format!("Replied to {}{}.", p.id, if p.resolved_at.is_some() { " and closed it" } else { "" }))
        }
        _ => Err(ToolError::Unknown),
    }
}

fn line(p: &Post) -> String {
    let place = match (&p.repo, &p.branch) {
        (Some(r), Some(b)) => format!(" [{r}@{b}]"),
        (Some(r), None) => format!(" [{r}]"),
        _ => String::new(),
    };
    let head = p.topic.as_deref().unwrap_or(&p.message);
    format!("- {} ({}){place}: {} — {}", p.agent, p.state.as_str(), super::t3::snippet(head, 160), p.id)
}

fn overlap_line(o: &Overlap) -> String {
    let who = o.members.iter().map(|m| format!("{}@{}", m.agent, m.machine)).collect::<Vec<_>>().join(", ");
    let what = if o.kind == "branch" { format!("branch {}", o.key) } else { o.key.clone() };
    format!("- {what}{}: {who}", o.repo.as_deref().map(|r| format!(" in {r}")).unwrap_or_default())
}

fn event_lines(events: &[AgentEvent]) -> String {
    let mut out = String::new();
    for e in events {
        let label = match e.kind.as_str() {
            "reply" => "Reply",
            "handoff" => "Handoff",
            "todo_done" => "Task done",
            other => other,
        };
        let _ = writeln!(out, "- {label} on {}: {}", e.post_id, super::t3::snippet(&e.text, 600));
    }
    out
}

async fn read(hub: &Arc<Hub>, args: &Value) -> Result<String, String> {
    let agent = opt_str(args, "for").map(valid_agent).transpose()?;
    let repo = opt_str(args, "repo").map(str::to_ascii_lowercase);
    let mut events = match &agent {
        Some(a) => hub.take_inbox(a)?,
        None => Vec::new(),
    };
    if let (Some(a), true) = (&agent, events.is_empty() && !wait_of(args).is_zero()) {
        let h = hub.clone();
        let a = a.clone();
        events = hub.wait_for(wait_of(args), || h.take_inbox(&a).ok().filter(|e| !e.is_empty())).await.unwrap_or_default();
    }
    let b = hub.board(true)?;
    let in_repo = |r: &Option<String>| repo.as_ref().is_none_or(|want| r.as_deref().is_some_and(|x| x.eq_ignore_ascii_case(want)));
    let mut out = format!("Board on {} — {} waiting on the human.\n", b.machine, b.needs_you.len());
    if let Some(a) = &agent {
        let _ = write!(out, "\n## For {a}\n{}", if events.is_empty() { "- nothing new\n".to_string() } else { event_lines(&events) });
    }
    let section = |title: &str, posts: Vec<&Post>| {
        if posts.is_empty() { String::new() } else { format!("\n## {title}\n{}\n", posts.iter().map(|p| line(p)).collect::<Vec<_>>().join("\n")) }
    };
    out += &section("Waiting on the human", b.needs_you.iter().filter(|p| in_repo(&p.repo)).collect());
    out += &section("Active agents", b.working.iter().filter(|p| in_repo(&p.repo)).collect());
    out += &section("Human's task list", b.tasks.iter().filter(|p| in_repo(&p.repo)).collect());
    let notes: Vec<&Post> = b.updates.iter().filter(|p| p.agent == super::store::YOU && in_repo(&p.repo)).take(10).collect();
    out += &section("Notes from the human", notes);
    let threads: Vec<String> = b
        .t3
        .threads
        .iter()
        .filter(|t| ["running", "waiting", "queued", "starting", "preparing"].contains(&t.run_status.as_str()) && in_repo(&Some(t.repo.clone())))
        .map(|t| format!("- {} ({}) [{}{}]: {} — thread {}", t.provider, t.run_status, t.repo, t.branch.as_deref().map(|b| format!("@{b}")).unwrap_or_default(), t.title, t.id))
        .collect();
    if !threads.is_empty() {
        let _ = write!(out, "\n## T3 threads running\n{}\n", threads.join("\n"));
    }
    let overlaps: Vec<String> = b.overlaps.iter().filter(|o| in_repo(&o.repo)).map(overlap_line).collect();
    if !overlaps.is_empty() {
        let _ = write!(out, "\n## ⚠ Overlaps (coordinate before changing these)\n{}\n", overlaps.join("\n"));
    }
    Ok(out)
}

async fn post(hub: &Arc<Hub>, args: &Value) -> Result<String, String> {
    let input: NewPost = serde_json::from_value(args.clone()).map_err(|e| format!("invalid arguments: {e}"))?;
    let p = hub.post(&input, Source::Mcp)?;
    let mut out = format!("Posted {} ({}).\n", p.id, p.state.as_str());
    let board = hub.board(true)?;
    let mine: Vec<String> = board
        .overlaps
        .iter()
        .filter(|o| o.members.iter().any(|m| m.post_id.as_deref() == Some(p.id.as_str())))
        .map(overlap_line)
        .collect();
    if !mine.is_empty() {
        let _ = write!(out, "\n⚠ Other agents are on the same work — coordinate first:\n{}\n", mine.join("\n"));
    }
    let earlier = hub.take_inbox(&p.agent)?;
    if !earlier.is_empty() {
        let _ = write!(out, "\nWaiting for you:\n{}", event_lines(&earlier));
    }
    let wait = wait_of(args);
    if p.state.asks_human() && !wait.is_zero() {
        let id = p.id.clone();
        let h = hub.clone();
        let answered = hub.wait_for(wait, || h.with_store(|s| s.get_post(&id)).ok().flatten().filter(|q| !q.replies.is_empty())).await;
        match answered {
            Some(q) => {
                let _ = write!(out, "\nThe human answered: {}\n", q.replies.iter().map(|r| r.message.as_str()).collect::<Vec<_>>().join(" / "));
                let _ = hub.take_inbox(&p.agent);
            }
            None => out += "\nNo answer yet. Check again later with base_read (for: your name).\n",
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::hub::testing::hub;
    use crate::agents::store::YOU;

    async fn rpc(h: &Arc<Hub>, v: Value) -> Value {
        handle(h, v.to_string().as_bytes()).await.unwrap()
    }

    #[tokio::test]
    async fn initialize_and_list_tools() {
        let (h, _p, _d) = hub();
        let r = rpc(&h, json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-03-26" } })).await;
        assert_eq!(r["result"]["protocolVersion"], "2025-03-26");
        assert!(handle(&h, br#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#).await.is_none());
        let r = rpc(&h, json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).await;
        let names: Vec<_> = r["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(names, vec!["base_read", "base_post", "base_reply"]);
    }

    #[tokio::test]
    async fn malformed_messages_get_json_rpc_errors() {
        let (h, _p, _d) = hub();
        assert_eq!(handle(&h, b"{nope").await.unwrap()["error"]["code"], -32700);
        assert_eq!(handle(&h, b"[]").await.unwrap()["error"]["code"], -32600);
        assert_eq!(rpc(&h, json!({ "jsonrpc": "2.0", "id": 3, "method": "nope" })).await["error"]["code"], -32601);
        let r = rpc(&h, json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": { "name": "base_post", "arguments": { "agent": "codex" } } })).await;
        assert_eq!(r["result"]["isError"], true);
        let r = rpc(&h, json!({ "jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": { "name": "base_post", "arguments": { "message": 5 } } })).await;
        assert_eq!(r["result"]["isError"], true);
    }

    #[tokio::test]
    async fn post_answer_and_read() {
        let (h, _p, _d) = hub();
        let call = |name: &str, args: Value| json!({ "jsonrpc": "2.0", "id": 9, "method": "tools/call", "params": { "name": name, "arguments": args } });
        let r = rpc(&h, call("base_post", json!({ "agent": "codex", "message": "Keep 14 or 30 days?", "state": "needs-you", "choices": ["14 days", "30 days"], "recommended": "30 days", "repo": "base", "branch": "main" }))).await;
        let text = r["result"]["content"][0]["text"].as_str().unwrap().to_string();
        assert!(text.starts_with("Posted post_"), "{text}");
        let id = text.split_whitespace().nth(1).unwrap().to_string();
        let r = rpc(&h, call("base_post", json!({ "agent": "claude", "message": "also on main", "repo": "base", "branch": "main" }))).await;
        assert!(r["result"]["content"][0]["text"].as_str().unwrap().contains("Other agents are on the same work"));
        let r = rpc(&h, call("base_read", json!({}))).await;
        let text = r["result"]["content"][0]["text"].as_str().unwrap();
        assert!(text.contains("Overlaps") && text.contains("branch main in base"), "{text}");
        assert!(text.contains("Waiting on the human") && text.contains("Keep 14 or 30 days?"), "{text}");
        h.reply(&id, YOU, Source::Human, "30 days", true).unwrap();
        let r = rpc(&h, call("base_read", json!({ "for": "codex" }))).await;
        let text = r["result"]["content"][0]["text"].as_str().unwrap();
        assert!(text.contains("Reply on") && text.contains("30 days"), "{text}");
    }

    #[tokio::test]
    async fn waits_for_the_answer_when_asked() {
        let (h, _p, _d) = hub();
        let h2 = h.clone();
        tokio::spawn(async move {
            for _ in 0..50 {
                tokio::time::sleep(Duration::from_millis(20)).await;
                if let Some(p) = h2.board(false).unwrap().needs_you.first() {
                    h2.reply(&p.id, YOU, Source::Human, "go ahead", true).unwrap();
                    return;
                }
            }
        });
        let r = rpc(&h, json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": "base_post", "arguments": { "agent": "codex", "message": "Deploy?", "state": "needs-you", "wait_seconds": 5 } } })).await;
        assert!(r["result"]["content"][0]["text"].as_str().unwrap().contains("The human answered: go ahead"));
    }

    #[test]
    fn llms_txt_mentions_the_token_only_when_needed() {
        assert!(llms_txt("http://127.0.0.1:3737", false).contains("http://127.0.0.1:3737/mcp"));
        assert!(!llms_txt("http://127.0.0.1:3737", false).contains("Bearer"));
        assert!(llms_txt("https://box.ts.net:8443", true).contains("Bearer <token>"));
    }
}
