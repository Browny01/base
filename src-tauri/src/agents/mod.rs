//! Agent board: a Bodo-style coordination board for coding agents
//! (docs/DECISIONS.md D-054…D-060). `init` wires it into the Tauri app; the
//! UI talks to it only through the `agents_*` commands below.

pub mod guard;
pub mod http;
pub mod hub;
pub mod mcp;
pub mod model;
pub mod outbound;
pub mod remote;
pub mod secrets;
pub mod store;
pub mod t3;
pub mod t3cli;
pub mod tailscale;
pub mod webhook;

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use hub::{ApiStatus, BoardState, Hooks, Hub};
use model::{valid_id, valid_thread_id, Source, WorkState};
use serde_json::Value;
use std::net::IpAddr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use store::YOU;
use tauri::{AppHandle, Emitter, Manager, State};

pub const CHANGED_EVENT: &str = "base://agents";

pub struct AgentsState {
    hub: Arc<Hub>,
    server: tokio::sync::Mutex<Option<http::ServerHandle>>,
}

type St<'a> = State<'a, AgentsInit>;

/// Managed before setup; filled once the data directory is known.
#[derive(Default)]
pub struct AgentsInit(Mutex<Option<Arc<AgentsState>>>);

impl AgentsInit {
    fn get(&self) -> Result<Arc<AgentsState>, String> {
        self.0.lock().map_err(|_| "agents lock poisoned".to_string())?.clone().ok_or_else(|| "agent board not ready".into())
    }
}

fn machine_name() -> String {
    let from_env = std::env::var("HOSTNAME").or_else(|_| std::env::var("COMPUTERNAME")).ok();
    let from_file = || std::fs::read_to_string("/etc/hostname").ok();
    from_env
        .or_else(from_file)
        .map(|h| h.trim().split('.').next().unwrap_or("").to_string())
        .filter(|h| !h.is_empty() && h.len() <= 64)
        .unwrap_or_else(|| "this machine".into())
}

/// Opens the board's storage and starts the T3 watcher, machine polling and (if enabled) the Agent API.
pub fn init(app: &AppHandle) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("agents");
    secrets::private_dir(&dir).map_err(|e| e.to_string())?;
    let store = store::Store::open(&dir.join("agents.sqlite3")).map_err(|e| e.to_string())?;
    let secrets = secrets::SecretStore::open(dir.join("secrets.json"))?;
    let (a, b) = (app.clone(), app.clone());
    let hooks = Hooks {
        on_change: Box::new(move || {
            let _ = a.emit_to("main", CHANGED_EVENT, ());
        }),
        notify: Box::new(move |title, body| {
            use tauri_plugin_notification::NotificationExt;
            let _ = b.notification().builder().title(title).body(body).show();
        }),
    };
    let hub = Arc::new(Hub::new(store, secrets, machine_name(), hooks));
    let state = Arc::new(AgentsState { hub: hub.clone(), server: tokio::sync::Mutex::new(None) });
    *app.state::<AgentsInit>().0.lock().map_err(|_| "agents lock poisoned")? = Some(state.clone());
    tauri::async_runtime::spawn(watch_t3(hub.clone()));
    tauri::async_runtime::spawn(background(hub.clone()));
    if hub.api.lock().map(|a| a.enabled).unwrap_or(false) {
        tauri::async_runtime::spawn(async move {
            let _ = apply_api(&state).await;
        });
    }
    Ok(())
}

/// Re-reads T3 when its database changes (and at least every 30 s); workflow questions every 15 s when enabled.
async fn watch_t3(hub: Arc<Hub>) {
    let Some(home) = t3::default_home() else { return };
    let reader = Arc::new(Mutex::new(t3::T3Reader::new(home.clone())));
    let mut last_stamp = None;
    let mut last_read = Instant::now() - Duration::from_secs(60);
    let mut last_questions = Instant::now() - Duration::from_secs(60);
    let mut questions = Vec::new();
    loop {
        let stamp = reader.lock().ok().and_then(|r| r.stamp());
        let due = stamp != last_stamp || last_read.elapsed() > Duration::from_secs(30);
        if last_questions.elapsed() > Duration::from_secs(15) {
            last_questions = Instant::now();
            let enabled = t3::workflows_enabled(&home);
            let fresh = if enabled { t3cli::workflow_questions().await } else { Vec::new() };
            if fresh != questions {
                questions = fresh;
                last_stamp = None;
            }
        }
        if due || last_stamp.is_none() {
            last_stamp = stamp;
            last_read = Instant::now();
            let (r, machine) = (reader.clone(), hub.machine.clone());
            let read = tauri::async_runtime::spawn_blocking(move || r.lock().map(|mut r| r.read(&machine)).ok()).await;
            if let Ok(Some(mut snap)) = read {
                snap.workflow_questions = questions.clone();
                hub.set_t3(snap);
            }
        }
        tokio::time::sleep(Duration::from_millis(2500)).await;
    }
}

/// Polls other machines every 20 s and prunes old board data hourly.
async fn background(hub: Arc<Hub>) {
    let mut last_prune = Instant::now() - Duration::from_secs(3600);
    loop {
        remote::poll_all(&hub).await;
        if last_prune.elapsed() >= Duration::from_secs(3600) {
            last_prune = Instant::now();
            let _ = hub.with_store(|s| s.prune(hub::now_ms()));
        }
        tokio::time::sleep(Duration::from_secs(20)).await;
    }
}

/// Starts, restarts or stops the server to match the saved settings.
async fn apply_api(state: &AgentsState) -> ApiStatus {
    let mut server = state.server.lock().await;
    if let Some(s) = server.take() {
        s.stop();
    }
    let cfg = state.hub.api.lock().map(|a| a.clone()).unwrap_or_default();
    let mut result: Result<Option<std::net::SocketAddr>, String> = Ok(None);
    if cfg.enabled {
        result = match cfg.bind.parse::<IpAddr>() {
            Ok(ip) if ip.is_unspecified() => Err("Pick a specific address, such as your tailnet IP, not all interfaces.".into()),
            Ok(ip) => {
                if !ip.is_loopback() {
                    // Make sure a token exists before anything can reach us from outside.
                    let _ = state.hub.with_secrets(|s| s.api_token());
                }
                http::start(state.hub.clone(), ip, cfg.port).await.map(|h| {
                    let addr = h.addr;
                    *server = Some(h);
                    Some(addr)
                })
            }
            Err(_) => Err("Bind address must be an IP address.".into()),
        };
    }
    state.hub.set_api(|a| {
        a.running = matches!(result, Ok(Some(_)));
        a.url = result.as_ref().ok().and_then(|addr| addr.map(|addr| format!("http://{addr}")));
        a.error = result.err();
    })
}

#[tauri::command]
pub fn agents_board(st: St) -> Result<BoardState, String> {
    st.get()?.hub.board(true)
}

#[tauri::command]
pub fn agents_add(st: St, kind: String, message: String, repo: Option<String>) -> Result<(), String> {
    let state = match kind.as_str() {
        "task" => WorkState::Todo,
        "note" => WorkState::Note,
        _ => return Err("kind must be task or note".into()),
    };
    st.get()?.hub.post_as_you(&message, state, repo.filter(|r| !r.trim().is_empty())).map(|_| ())
}

#[tauri::command]
pub fn agents_reply(st: St, post_id: String, message: String, resolve: bool) -> Result<(), String> {
    st.get()?.hub.reply(valid_id(&post_id)?, YOU, Source::Human, &message, resolve).map(|_| ())
}

/// `done` closes a post, `reopen` undoes that, `later` moves a question to tasks.
#[tauri::command]
pub fn agents_set(st: St, post_id: String, action: String) -> Result<(), String> {
    let hub = &st.get()?.hub;
    let id = valid_id(&post_id)?;
    match action.as_str() {
        "done" => hub.resolve(id, YOU).map(|_| ()),
        "reopen" => hub.reopen(id),
        "later" => hub.defer(id),
        _ => Err("unknown action".into()),
    }
}

/// Hides (or, with `undo`, shows again) a T3 request or workflow question on this board.
#[tauri::command]
pub fn agents_dismiss(st: St, key: String, undo: bool) -> Result<(), String> {
    if key.len() > 600 || !key.starts_with("t3:") {
        return Err("invalid key".into());
    }
    st.get()?.hub.dismiss(&key, undo)
}

#[tauri::command]
pub fn agents_attachment(st: St, id: String) -> Result<Option<Value>, String> {
    if id.len() != 64 || !id.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("invalid attachment id".into());
    }
    let row = st.get()?.hub.with_store(|s| s.attachment(&id))?;
    Ok(row.map(|(mime, data)| serde_json::json!({ "mime": mime, "dataBase64": B64.encode(data) })))
}

#[tauri::command]
pub async fn agents_thread_send(thread_id: String, message: String) -> Result<(), String> {
    let message = model::valid_message(&message)?;
    t3cli::thread_send(&valid_thread_id(&thread_id)?, &message).await
}

#[tauri::command]
pub async fn agents_thread_show(thread_id: String) -> Result<Value, String> {
    t3cli::thread_show(&valid_thread_id(&thread_id)?).await
}

#[tauri::command]
pub async fn agents_workflow_answer(run_id: String, wait_name: String, choice: String) -> Result<(), String> {
    t3cli::workflow_signal(&run_id, &wait_name, &model::clean_text(&choice, model::MAX_CHOICE)).await
}

#[tauri::command]
pub async fn agents_api_configure(st: St<'_>, enabled: bool, bind: String, port: u16, notify: bool) -> Result<ApiStatus, String> {
    let state = st.get()?;
    if port < 1024 {
        return Err("Use a port from 1024 to 65535.".into());
    }
    state.hub.set_api(|a| {
        a.enabled = enabled;
        a.bind = bind.trim().to_string();
        a.port = port;
        a.notify = notify;
    });
    Ok(apply_api(&state).await)
}

/// The bearer token, for the Connect dialog's copy button. Never logged.
#[tauri::command]
pub fn agents_api_token(st: St, rotate: bool) -> Result<String, String> {
    st.get()?.hub.with_secrets(|s| if rotate { s.rotate_api_token() } else { s.api_token() })
}

#[tauri::command]
pub async fn agents_tailscale() -> tailscale::TailscaleInfo {
    tailscale::status().await
}

#[tauri::command]
pub async fn agents_machine_add(st: St<'_>, name: String, url: String, token: String) -> Result<(), String> {
    let hub = st.get()?.hub.clone();
    let m = remote::add(&hub, &name, &url, &token)?;
    remote::poll(&hub, &m).await;
    Ok(())
}

#[tauri::command]
pub fn agents_machine_remove(st: St, id: String) -> Result<(), String> {
    remote::remove(&st.get()?.hub, &id)
}

#[tauri::command]
pub async fn agents_remote_reply(st: St<'_>, machine_id: String, post_id: String, message: String) -> Result<(), String> {
    let hub = st.get()?.hub.clone();
    remote::reply(&hub, &machine_id, &post_id, &message).await
}
