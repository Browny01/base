use axum::{
    extract::{DefaultBodyLimit, Query, State as HttpState},
    http::{HeaderMap, StatusCode},
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse, Response,
    },
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    fs::{self, OpenOptions},
    io::Write,
    net::Ipv4Addr,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use subtle::ConstantTimeEq;
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tokio::sync::oneshot;
use uuid::Uuid;

const MAX_LOG: usize = 200;
const MAX_PENDING: usize = 50;
const MAX_TEXT: usize = 6_000;

#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Operation {
    CreateTask { title: String, notes: String },
    CreatePage { title: String, notes: String },
    UpdateTask { id: String, title: String },
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Proposal {
    id: String,
    workspace_id: String,
    operation: Operation,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Audit {
    sequence: u64,
    timestamp: u64,
    workspace_id: String,
    action: String,
    outcome: String,
}

struct Grant {
    workspace: String,
    allow_proposals: bool,
    hash: [u8; 32],
    port: u16,
    shutdown: oneshot::Sender<()>,
}

#[derive(Default)]
struct Service {
    grant: Option<Grant>,
    pending: Vec<Proposal>,
    audit: VecDeque<Audit>,
    sequence: u64,
    log_path: Option<PathBuf>,
}

#[derive(Default, Clone)]
pub struct Bridge(Arc<Mutex<Service>>);

#[derive(Clone)]
struct Context {
    database: Arc<Mutex<super::db::Db>>,
    bridge: Bridge,
    port: u16,
}

impl Context {
    fn read<T>(&self, read: impl FnOnce(&super::db::Db) -> Result<T, String>) -> Result<T, String> {
        let db = self
            .database
            .lock()
            .map_err(|_| "Bridge database unavailable.")?;
        read(&db)
    }
}

fn router(context: Context) -> Router {
    Router::new()
        .route("/mcp", post(mcp))
        .route("/v1", post(api))
        .route("/v1/events", get(events))
        .layer(DefaultBodyLimit::max(32 * 1024))
        .with_state(context)
}

fn main_window(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Open the main Base window.".into())
    }
}

fn digest(text: &str) -> [u8; 32] {
    Sha256::digest(text.as_bytes()).into()
}

fn audit(service: &mut Service, workspace: &str, action: &str, outcome: &str) {
    service.sequence += 1;
    let row = Audit {
        sequence: service.sequence,
        timestamp: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs(),
        workspace_id: workspace.to_owned(),
        action: action.to_owned(),
        outcome: outcome.to_owned(),
    };
    let trimmed = service.audit.len() == MAX_LOG;
    if trimmed {
        service.audit.pop_front();
    }
    service.audit.push_back(row.clone());
    if let Some(path) = &service.log_path {
        let result = if trimmed {
            let temp = path.with_extension("tmp");
            let text = service
                .audit
                .iter()
                .filter_map(|entry| serde_json::to_string(entry).ok())
                .collect::<Vec<_>>()
                .join("\n")
                + "\n";
            fs::write(&temp, text).and_then(|_| fs::rename(temp, path))
        } else {
            OpenOptions::new()
                .create(true)
                .append(true)
                .open(path)
                .and_then(|mut file| writeln!(file, "{}", serde_json::to_string(&row).unwrap()))
        };
        if let Err(error) = result {
            eprintln!("Base Bridge audit write failed: {error}");
        }
    }
}

#[tauri::command]
pub async fn bridge_start(
    window: WebviewWindow,
    app: AppHandle,
    bridge: State<'_, Bridge>,
    workspace: String,
    allow_proposals: bool,
) -> Result<Value, String> {
    main_window(&window)?;
    if !super::with_db(&app.state(), |db| {
        db.list_workspaces()
            .map(|rows| {
                rows.iter()
                    .any(|row| row["id"] == workspace && row["archivedAt"].is_null())
            })
            .map_err(|e| e.to_string())
    })? {
        return Err("Workspace not found.".into());
    }
    let database = super::db::Db::open_readonly(&super::data_dir(&app)?.join("base.sqlite3"))
        .map_err(|_| "Couldn't open the workspace database for Bridge.")?;
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .await
        .map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let (shutdown, receiver) = oneshot::channel();
    let token = format!(
        "base_{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    );
    {
        let mut service = bridge.0.lock().map_err(|_| "Bridge is unavailable.")?;
        if service.grant.is_some() {
            return Err("Stop the existing connection before starting another.".into());
        }
        if service.log_path.is_none() {
            let path = super::data_dir(&app)?.join("bridge-audit.jsonl");
            if fs::metadata(&path).is_ok_and(|meta| meta.len() <= 1_000_000) {
                if let Ok(text) = fs::read_to_string(&path) {
                    service.audit = text
                        .lines()
                        .filter_map(|line| serde_json::from_str(line).ok())
                        .collect();
                    while service.audit.len() > MAX_LOG {
                        service.audit.pop_front();
                    }
                    service.sequence = service.audit.back().map_or(0, |row| row.sequence);
                }
            }
            service.log_path = Some(path);
        }
        service.grant = Some(Grant {
            workspace: workspace.clone(),
            allow_proposals,
            hash: digest(&token),
            port,
            shutdown,
        });
        audit(&mut service, &workspace, "access", "enabled");
    }
    let router = router(Context {
        database: Arc::new(Mutex::new(database)),
        bridge: bridge.inner().clone(),
        port,
    });
    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router)
            .with_graceful_shutdown(async {
                let _ = receiver.await;
            })
            .await;
    });
    Ok(json!({ "endpoint": format!("http://127.0.0.1:{port}/mcp"), "token": token }))
}

#[tauri::command]
pub fn bridge_stop(window: WebviewWindow, bridge: State<'_, Bridge>) -> Result<(), String> {
    main_window(&window)?;
    let mut service = bridge.0.lock().map_err(|_| "Bridge is unavailable.")?;
    if let Some(grant) = service.grant.take() {
        let _ = grant.shutdown.send(());
        service.pending.clear();
        audit(&mut service, &grant.workspace, "access", "revoked");
    }
    Ok(())
}

#[tauri::command]
pub fn bridge_status(
    window: WebviewWindow,
    bridge: State<'_, Bridge>,
    workspace: String,
) -> Result<Value, String> {
    main_window(&window)?;
    let service = bridge.0.lock().map_err(|_| "Bridge is unavailable.")?;
    Ok(json!({
        "active": service.grant.is_some(),
        "workspace": service.grant.as_ref().map(|grant| &grant.workspace),
        "pending": service.pending.iter().filter(|proposal| proposal.workspace_id == workspace).collect::<Vec<_>>(),
        "audit": service.audit.iter().rev().filter(|row| row.workspace_id == workspace).take(30).collect::<Vec<_>>()
    }))
}

#[tauri::command]
pub fn bridge_review(
    window: WebviewWindow,
    bridge: State<'_, Bridge>,
    workspace: String,
    id: String,
    approve: bool,
) -> Result<Option<Operation>, String> {
    main_window(&window)?;
    let mut service = bridge.0.lock().map_err(|_| "Bridge is unavailable.")?;
    let position = service
        .pending
        .iter()
        .position(|p| p.id == id && p.workspace_id == workspace)
        .ok_or("Proposal is no longer available.")?;
    let proposal = service.pending.remove(position);
    audit(
        &mut service,
        &workspace,
        "proposal",
        if approve { "approved" } else { "dismissed" },
    );
    Ok(approve.then_some(proposal.operation))
}

fn authenticate(headers: &HeaderMap, port: u16, service: &Service) -> Option<(String, bool)> {
    // The service accepts native clients only, and blocks browser and rebinding origins.
    let expected_host = format!("127.0.0.1:{port}");
    if headers.contains_key("origin") || headers.get("host")?.to_str().ok()? != expected_host {
        return None;
    }
    let token = headers
        .get("authorization")?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")?;
    let grant = service.grant.as_ref()?;
    if grant.port != port || !bool::from(digest(token).ct_eq(&grant.hash)) {
        return None;
    }
    Some((grant.workspace.clone(), grant.allow_proposals))
}

fn list_tools(allow: bool) -> Vec<Value> {
    let mut tools = vec![
        json!({ "name": "base_search", "description": "Search task titles and readable pages in the authorized Base workspace.",
            "inputSchema": { "type": "object", "required": ["query"], "properties": { "query": {"type":"string","maxLength":200} }, "additionalProperties": false } }),
        json!({ "name": "base_get", "description": "Get one readable task or page from the authorized workspace.",
            "inputSchema": { "type": "object", "required": ["type","id"], "properties": { "type": {"enum":["task","page"]}, "id":{"type":"string"} }, "additionalProperties": false } }),
        json!({ "name": "base_events", "description": "Poll workspace activity events after a sequence number.",
            "inputSchema": { "type": "object", "properties": { "after": {"type":"integer","minimum":0} }, "additionalProperties": false } }),
    ];
    if allow {
        tools.push(json!({ "name": "base_propose", "description": "Queue a task or page change for the user to approve in Base.",
            "inputSchema": { "type": "object", "required": ["kind","title"], "properties": {
                "kind": {"enum":["createTask","createPage","updateTask"]}, "title":{"type":"string","maxLength":300},
                "notes":{"type":"string","maxLength":6000}, "id":{"type":"string"} }, "additionalProperties": false } }));
    }
    tools
}

fn limited(value: &Value) -> String {
    value
        .as_str()
        .unwrap_or("")
        .chars()
        .take(MAX_TEXT)
        .collect()
}

fn readable(table: &str, value: &Value) -> Option<Value> {
    if !value["deletedAt"].is_null() || (table == "pages" && value["private"] == true) {
        return None;
    }
    let kind = if table == "tasks" { "task" } else { "page" };
    Some(
        json!({ "id": value["id"], "type": kind, "title": limited(&value["title"]),
        "text": limited(&value[if kind == "task" { "notes" } else { "content" }]),
        "status": value["status"], "dueDate": value["dueDate"], "updatedAt": value["updatedAt"] }),
    )
}

fn run(
    context: &Context,
    service: &mut Service,
    workspace: &str,
    allow: bool,
    name: &str,
    args: Value,
) -> Result<Value, String> {
    match name {
        "base_search" => {
            let query = args["query"]
                .as_str()
                .filter(|q| !q.trim().is_empty() && q.chars().count() <= 200)
                .ok_or("Enter a query of 1–200 characters.")?
                .trim()
                .to_lowercase();
            context.read(|db| {
                let mut results = Vec::new();
                for table in ["tasks", "pages"] {
                    for row in db.bridge_search(table, workspace, &query)? {
                        if let Some(record) = readable(table, &row) {
                            results.push(json!({ "id": record["id"], "type": record["type"], "title": record["title"] }));
                        }
                        if results.len() >= 30 {
                            break;
                        }
                    }
                    if results.len() >= 30 {
                        break;
                    }
                }
                Ok(json!({ "results": results }))
            })
        }
        "base_get" => {
            let table = match args["type"].as_str() {
                Some("task") => "tasks",
                Some("page") => "pages",
                _ => return Err("Select task or page.".into()),
            };
            let id = args["id"].as_str().ok_or("Record ID is required.")?;
            super::db::safe_id(id)?;
            context.read(|db| {
                db.bridge_get(table, workspace, id)?
                    .and_then(|row| readable(table, &row))
                    .ok_or_else(|| "Record not found.".into())
            })
        }
        "base_events" => {
            let after = args["after"].as_u64().unwrap_or(0);
            let records: Vec<_> = service
                .audit
                .iter()
                .filter(|row| {
                    row.workspace_id == workspace
                        && row.sequence > after
                        && row.action != "base_events"
                })
                .collect();
            Ok(json!({ "events": records, "cursor": service.sequence }))
        }
        "base_propose" if allow => {
            if service.pending.len() >= MAX_PENDING {
                return Err("Base has too many pending proposals.".into());
            }
            let mut args = args;
            if let Some(object) = args.as_object_mut() {
                object.entry("notes").or_insert(json!(""));
            }
            let operation: Operation =
                serde_json::from_value(args).map_err(|_| "Invalid proposal fields.")?;
            let (title, notes) = match &operation {
                Operation::CreateTask { title, notes } | Operation::CreatePage { title, notes } => {
                    (title, notes.as_str())
                }
                Operation::UpdateTask { id, title } => {
                    super::db::safe_id(id)?;
                    let exists = context.read(|db| {
                        Ok(db
                            .bridge_get("tasks", workspace, id)?
                            .is_some_and(|row| row["deletedAt"].is_null()))
                    })?;
                    if !exists {
                        return Err("Task not found.".into());
                    }
                    (title, "")
                }
            };
            if title.trim().is_empty()
                || title.chars().count() > 300
                || notes.chars().count() > MAX_TEXT
            {
                return Err("Proposal text exceeds the allowed length.".into());
            }
            let id = Uuid::new_v4().to_string();
            service.pending.push(Proposal {
                id: id.clone(),
                workspace_id: workspace.to_owned(),
                operation,
            });
            Ok(json!({ "proposalId": id, "status": "awaiting_approval" }))
        }
        _ => Err("This operation is unavailable with the current access scope.".into()),
    }
}

fn call(
    context: &Context,
    service: &mut Service,
    workspace: &str,
    allow: bool,
    name: &str,
    args: Value,
) -> Result<Value, String> {
    let result = run(context, service, workspace, allow, name, args);
    let action = match name {
        "base_search" | "base_get" | "base_events" | "base_propose" => name,
        _ => "unknown_operation",
    };
    audit(
        service,
        workspace,
        action,
        if result.is_ok() { "ok" } else { "denied" },
    );
    result
}

#[derive(Deserialize)]
struct Cursor {
    after: Option<u64>,
}

async fn events(
    HttpState(context): HttpState<Context>,
    headers: HeaderMap,
    Query(query): Query<Cursor>,
) -> Response {
    {
        let Ok(service) = context.bridge.0.lock() else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        if authenticate(&headers, context.port, &service).is_none() {
            return StatusCode::UNAUTHORIZED.into_response();
        }
    }
    let stream = futures_util::stream::unfold(
        (context, headers, query.after.unwrap_or(0)),
        |(context, headers, mut after)| async move {
            loop {
                let next = {
                    let service = context.bridge.0.lock().ok()?;
                    let (workspace, _) = authenticate(&headers, context.port, &service)?;
                    service
                        .audit
                        .iter()
                        .find(|row| {
                            row.workspace_id == workspace
                                && row.sequence > after
                                && matches!(
                                    row.action.as_str(),
                                    "workspace_change" | "proposal" | "access"
                                )
                        })
                        .cloned()
                };
                if let Some(row) = next {
                    after = row.sequence;
                    let event = Event::default()
                        .id(after.to_string())
                        .event(&row.action)
                        .data(serde_json::to_string(&row).ok()?);
                    return Some((
                        Ok::<_, std::convert::Infallible>(event),
                        (context, headers, after),
                    ));
                }
                tokio::time::sleep(std::time::Duration::from_secs(1)).await;
            }
        },
    );
    Sse::new(stream)
        .keep_alive(KeepAlive::default())
        .into_response()
}

async fn api(
    HttpState(context): HttpState<Context>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let Ok(mut service) = context.bridge.0.lock() else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    let Some((workspace, allow)) = authenticate(&headers, context.port, &service) else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    let name = body["operation"].as_str().unwrap_or("");
    match call(
        &context,
        &mut service,
        &workspace,
        allow,
        name,
        body["arguments"].clone(),
    ) {
        Ok(result) => Json(result).into_response(),
        Err(error) => (StatusCode::BAD_REQUEST, Json(json!({ "error": error }))).into_response(),
    }
}

async fn mcp(
    HttpState(context): HttpState<Context>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let Ok(mut service) = context.bridge.0.lock() else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    let Some((workspace, allow)) = authenticate(&headers, context.port, &service) else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    let id = body["id"].clone();
    let method = body["method"].as_str().unwrap_or("");
    if body["jsonrpc"] != "2.0" || method.is_empty() {
        return Json(
            json!({"jsonrpc":"2.0","id":id,"error":{"code":-32600,"message":"Invalid request"}}),
        )
        .into_response();
    }
    if method.starts_with("notifications/") && body.get("id").is_none() {
        return StatusCode::ACCEPTED.into_response();
    }
    let result = match method {
        "initialize" => {
            json!({ "protocolVersion": "2025-11-25", "serverInfo": { "name": "Base", "version": "0.7" }, "capabilities": { "tools": {} } })
        }
        "ping" => json!({}),
        "tools/list" => json!({ "tools": list_tools(allow) }),
        "tools/call" => {
            let name = body["params"]["name"].as_str().unwrap_or("");
            let result = call(
                &context,
                &mut service,
                &workspace,
                allow,
                name,
                body["params"]["arguments"].clone(),
            );
            let is_error = result.is_err();
            let text = result
                .map(|value| value.to_string())
                .unwrap_or_else(|error| error);
            json!({ "content": [{ "type": "text", "text": text }], "isError": is_error })
        }
        _ => return Json(
            json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Method not found"}}),
        )
        .into_response(),
    };
    Json(json!({"jsonrpc":"2.0", "id": id, "result": result})).into_response()
}

pub fn record_change(app: &AppHandle, table: &str, rows: &[Value]) {
    if !matches!(table, "tasks" | "pages") {
        return;
    }
    let bridge = app.state::<Bridge>();
    let Ok(mut service) = bridge.0.lock() else {
        return;
    };
    let Some(grant) = service.grant.as_ref() else {
        return;
    };
    let workspace = grant.workspace.clone();
    if rows
        .iter()
        .any(|row| row["workspaceId"] == workspace && row["private"] != true)
    {
        audit(&mut service, &workspace, "workspace_change", "saved");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn token_and_host_are_required_and_browser_origins_are_denied() {
        let (shutdown, _) = oneshot::channel();
        let service = Service {
            grant: Some(Grant {
                workspace: "workspace".into(),
                allow_proposals: false,
                hash: digest("only-this-token"),
                port: 9090,
                shutdown,
            }),
            ..Service::default()
        };
        let mut headers = HeaderMap::new();
        headers.insert("host", "127.0.0.1:9090".parse().unwrap());
        headers.insert("authorization", "Bearer only-this-token".parse().unwrap());
        assert_eq!(
            authenticate(&headers, 9090, &service),
            Some(("workspace".into(), false))
        );
        headers.insert("origin", "https://example.com".parse().unwrap());
        assert!(authenticate(&headers, 9090, &service).is_none());
        headers.remove("origin");
        headers.insert("authorization", "Bearer wrong".parse().unwrap());
        assert!(authenticate(&headers, 9090, &service).is_none());
    }
    #[test]
    fn private_and_deleted_records_are_excluded() {
        assert!(readable("pages", &json!({"private":true})).is_none());
        assert!(readable("tasks", &json!({"deletedAt":1})).is_none());
        assert!(readable("pages", &json!({"title":"Public"})).is_some());
    }
    #[test]
    fn loopback_mcp_uses_scoped_database_and_queues_proposals() {
        tauri::async_runtime::block_on(async {
            let mut db = super::super::db::Db::open_in_memory().unwrap();
            db.put_many("pages", &[
                json!({"id":"public","title":"Sample public","workspaceId":"w"}),
                json!({"id":"private","title":"Sample private","private":true,"workspaceId":"w"}),
                json!({"id":"elsewhere","title":"Sample other","workspaceId":"other"}),
            ]).unwrap();
            let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
                .await
                .unwrap();
            let port = listener.local_addr().unwrap().port();
            let bridge = Bridge::default();
            let (shutdown, _) = oneshot::channel();
            bridge.0.lock().unwrap().grant = Some(Grant {
                workspace: "w".into(),
                allow_proposals: true,
                hash: digest("test-token"),
                port,
                shutdown,
            });
            let app = router(Context {
                database: Arc::new(Mutex::new(db)),
                bridge: bridge.clone(),
                port,
            });
            let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
            let http = reqwest::Client::builder().use_preconfigured_tls(crate::net::tls_config().unwrap()).build().unwrap();
            let url = format!("http://127.0.0.1:{port}/mcp");
            let search = json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"base_search","arguments":{"query":"sample"}}});
            assert_eq!(
                http.post(&url)
                    .json(&search)
                    .send()
                    .await
                    .unwrap()
                    .status()
                    .as_u16(),
                401
            );
            let response: Value = http
                .post(&url)
                .bearer_auth("test-token")
                .json(&search)
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            let result: Value =
                serde_json::from_str(response["result"]["content"][0]["text"].as_str().unwrap())
                    .unwrap();
            assert_eq!(result["results"].as_array().unwrap().len(), 1);
            assert_eq!(result["results"][0]["id"], "public");
            let proposal = json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"base_propose","arguments":{"kind":"createTask","title":"A proposed task"}}});
            let response: Value = http
                .post(&url)
                .bearer_auth("test-token")
                .json(&proposal)
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            assert_eq!(response["result"]["isError"], false);
            assert_eq!(bridge.0.lock().unwrap().pending.len(), 1);
            bridge
                .0
                .lock()
                .unwrap()
                .grant
                .as_mut()
                .unwrap()
                .allow_proposals = false;
            let response: Value = http
                .post(&url)
                .bearer_auth("test-token")
                .json(&proposal)
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            assert_eq!(response["result"]["isError"], true);
            assert_eq!(bridge.0.lock().unwrap().pending.len(), 1);
            server.abort();
        });
    }
}
