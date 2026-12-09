mod agents;
mod cloud_session;
mod db;
mod net;
mod legacy;
mod connectivity;
mod bridge;
mod memory;

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use db::{safe_id, Db};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

type DbState = Mutex<Option<Db>>;

/// Set when `base --capture` launched the app before the UI was listening.
static PENDING_CAPTURE: AtomicBool = AtomicBool::new(false);
/// Closing the main window hides it to the tray so reminders keep firing.
static KEEP_RUNNING: AtomicBool = AtomicBool::new(true);

#[tauri::command]
fn set_background_mode(enabled: bool) {
    KEEP_RUNNING.store(enabled, Ordering::SeqCst);
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
const CAPTURE_EVENT: &str = "base://capture";

fn with_db<T>(state: &State<DbState>, f: impl FnOnce(&mut Db) -> Result<T, String>) -> Result<T, String> {
    let mut guard = state.lock().map_err(|_| "database lock poisoned".to_string())?;
    let db = guard.as_mut().ok_or("database not open")?;
    f(db)
}

/// Creates `dir` and, on Unix, makes it owner-only. The database, its WAL files and the
/// JSON backups hold all of the user's data in plain text, so other local accounts must
/// not be able to read them regardless of the umask.
fn private_dir(dir: &std::path::Path) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    private_dir(&dir)?;
    Ok(dir)
}

fn backup_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = data_dir(app)?.join("backups");
    private_dir(&dir)?;
    Ok(dir)
}

/// Writes `bytes` to `tmp` (owner-only on Unix), then renames over `path`.
fn write_private(tmp: &std::path::Path, path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut f = opts.open(tmp).map_err(|e| e.to_string())?;
    f.write_all(bytes).map_err(|e| e.to_string())?;
    f.sync_all().map_err(|e| e.to_string())?;
    std::fs::rename(tmp, path).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_open(app: AppHandle, state: State<DbState>) -> Result<(), String> {
    let mut guard = state.lock().map_err(|_| "database lock poisoned".to_string())?;
    if guard.is_some() {
        return Ok(());
    }
    *guard = Some(Db::open(&data_dir(&app)?.join("base.sqlite3")).map_err(|e| e.to_string())?);
    Ok(())
}

#[tauri::command]
fn db_list_workspaces(state: State<DbState>) -> Result<Vec<Value>, String> {
    with_db(&state, |db| db.list_workspaces().map_err(|e| e.to_string()))
}

#[tauri::command]
fn db_put_workspace(state: State<DbState>, workspace: Value) -> Result<(), String> {
    with_db(&state, |db| db.put_workspace(&workspace))
}

#[tauri::command]
fn db_list(state: State<DbState>, table: String, workspace_id: String) -> Result<Vec<Value>, String> {
    with_db(&state, |db| db.list(&table, &workspace_id))
}

#[tauri::command]
fn db_put_many(app: AppHandle, state: State<DbState>, table: String, records: Vec<Value>) -> Result<(), String> {
    with_db(&state, |db| db.put_many(&table, &records))?;
    bridge::record_change(&app, &table, &records);
    Ok(())
}

#[tauri::command]
fn db_delete_many(state: State<DbState>, table: String, ids: Vec<String>) -> Result<(), String> {
    with_db(&state, |db| db.delete_many(&table, &ids))
}

#[tauri::command]
fn db_count(state: State<DbState>, table: String, workspace_id: String) -> Result<i64, String> {
    with_db(&state, |db| db.count(&table, &workspace_id))
}

#[tauri::command]
fn db_put_attachment(state: State<DbState>, id: String, mime: String, data_base64: String) -> Result<(), String> {
    let bytes = B64.decode(data_base64).map_err(|e| e.to_string())?;
    with_db(&state, |db| db.put_attachment(&id, &mime, &bytes))
}

#[tauri::command]
fn db_get_attachment(state: State<DbState>, id: String) -> Result<Option<Value>, String> {
    with_db(&state, |db| {
        Ok(db.get_attachment(&id)?.map(|(mime, data)| serde_json::json!({ "mime": mime, "dataBase64": B64.encode(data) })))
    })
}

#[tauri::command]
fn db_put_page_version(state: State<DbState>, version: Value) -> Result<(), String> {
    with_db(&state, |db| db.put_page_version(&version))
}

#[tauri::command]
fn db_list_page_versions(state: State<DbState>, page_id: String, limit: i64) -> Result<Vec<Value>, String> {
    with_db(&state, |db| db.list_page_versions(&page_id, limit))
}

#[tauri::command]
fn db_read_cache(state: State<DbState>, workspace_id: String) -> Result<Option<String>, String> {
    with_db(&state, |db| db.read_cache(&workspace_id))
}

#[tauri::command]
fn db_write_cache(state: State<DbState>, workspace_id: String, json: String) -> Result<(), String> {
    with_db(&state, |db| db.write_cache(&workspace_id, &json))
}

#[tauri::command]
async fn net_fetch_text(url: String) -> Result<Value, String> {
    net::fetch_text(&url).await
}

#[tauri::command]
async fn net_fetch_image(url: String) -> Result<Value, String> {
    let (mime, bytes) = net::fetch_image(&url).await?;
    Ok(serde_json::json!({ "mime": mime, "dataBase64": B64.encode(bytes) }))
}

#[tauri::command]
fn os_notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
    use tauri_plugin_notification::NotificationExt;
    app.notification().builder().title(title).body(body).show().map_err(|e| e.to_string())
}

/// The capture window saved something: hide it and tell the main window to reload captures.
#[tauri::command]
fn capture_done(app: AppHandle, saved: bool) {
    if let Some(w) = app.get_webview_window("capture") {
        let _ = w.hide();
    }
    if saved {
        let _ = app.emit_to("main", "base://captured", ());
    }
}

#[tauri::command]
fn db_put_activity(state: State<DbState>, rows: Vec<Value>) -> Result<(), String> {
    with_db(&state, |db| db.put_activity(&rows))
}

#[tauri::command]
fn db_list_activity(state: State<DbState>, entity_id: String, limit: i64) -> Result<Vec<Value>, String> {
    with_db(&state, |db| db.list_activity(&entity_id, limit))
}

/// Backups are plain JSON files in `<app data>/backups/`, indexed in SQLite.
/// Keeping them outside the database means a damaged database can't take its backups with it.
#[tauri::command]
fn backup_write(app: AppHandle, state: State<DbState>, meta: Value, json: String) -> Result<(), String> {
    let id = safe_id(meta.get("id").and_then(Value::as_str).ok_or("meta.id missing")?)?.to_string();
    let path = backup_dir(&app)?.join(format!("{id}.json"));
    let tmp = path.with_extension("json.tmp");
    write_private(&tmp, &path, json.as_bytes())?;
    with_db(&state, |db| db.put_backup_meta(&meta))
}

#[tauri::command]
fn backup_list(state: State<DbState>) -> Result<Vec<Value>, String> {
    with_db(&state, |db| db.list_backup_meta())
}

#[tauri::command]
fn backup_read(app: AppHandle, id: String) -> Result<Option<String>, String> {
    let path = backup_dir(&app)?.join(format!("{}.json", safe_id(&id)?));
    match std::fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn backup_delete(app: AppHandle, state: State<DbState>, id: String) -> Result<(), String> {
    let path = backup_dir(&app)?.join(format!("{}.json", safe_id(&id)?));
    let _ = std::fs::remove_file(path);
    with_db(&state, |db| db.delete_backup_meta(&id))
}

/// Called once by the UI after it starts listening, to catch a capture request made at launch.
#[tauri::command]
fn take_pending_capture() -> bool {
    PENDING_CAPTURE.swap(false, Ordering::SeqCst)
}

/// Shows the small always-on-top capture window, creating it on first use.
fn request_capture(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("capture") {
        let _ = w.show();
        let _ = w.center();
        let _ = w.set_focus();
        let _ = w.emit("base://capture-shown", ());
        return;
    }
    let built = tauri::WebviewWindowBuilder::new(app, "capture", tauri::WebviewUrl::App("index.html?capture=1".into()))
        .title("Quick capture")
        .inner_size(580.0, 200.0)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .center()
        .focused(true)
        .build();
    if let Err(e) = built {
        // Fall back to the in-app capture dialog.
        eprintln!("[base] capture window failed: {e}");
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.show();
            let _ = w.set_focus();
        }
        let _ = app.emit_to("main", CAPTURE_EVENT, ());
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if std::env::args().any(|a| a == "--capture") {
        PENDING_CAPTURE.store(true, Ordering::SeqCst);
    }
    tauri::Builder::default()
        // Must be first: a second `base` (e.g. `base --capture` from a window-manager key
        // binding) forwards its arguments here and exits.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if argv.iter().any(|a| a == "--capture") {
                request_capture(app);
            } else if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            if PENDING_CAPTURE.swap(false, Ordering::SeqCst) {
                request_capture(app.handle());
            }
            if let Err(e) = agents::init(app.handle()) {
                eprintln!("[base] agent board unavailable: {e}");
            }
            #[cfg(desktop)]
            {
                use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
                use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
                let open = MenuItem::with_id(app, "open", "Open Base", true, None::<&str>)?;
                let capture = MenuItem::with_id(app, "capture", "Quick capture", true, None::<&str>)?;
                let quit = MenuItem::with_id(app, "quit", "Quit Base", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&open, &capture, &PredefinedMenuItem::separator(app)?, &quit])?;
                let mut tray = TrayIconBuilder::with_id("base")
                    .tooltip("Base")
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event(|app, event| match event.id().as_ref() {
                        "open" => show_main(app),
                        "capture" => request_capture(app),
                        "quit" => app.exit(0),
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click { button: MouseButton::Left, .. } = event {
                            show_main(tray.app_handle());
                        }
                    });
                if let Some(icon) = app.default_window_icon() {
                    tray = tray.icon(icon.clone());
                }
                // A missing tray (some Linux desktops) must not stop the app.
                if let Err(e) = tray.build(app) {
                    eprintln!("[base] tray unavailable: {e}");
                    KEEP_RUNNING.store(false, Ordering::SeqCst);
                }
            }
            #[cfg(desktop)]
            {
                use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
                let capture = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::Space);
                app.handle().plugin(
                    tauri_plugin_global_shortcut::Builder::new()
                        .with_handler(move |app, shortcut, event| {
                            if shortcut == &capture && event.state() == ShortcutState::Pressed {
                                request_capture(app);
                            }
                        })
                        .build(),
                )?;
                // Not available on every platform (e.g. Wayland compositors); `base --capture` covers those.
                if let Err(e) = app.global_shortcut().register(capture) {
                    eprintln!("[base] global capture shortcut unavailable: {e}");
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" && KEEP_RUNNING.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .manage::<DbState>(Mutex::new(None))
        .manage(bridge::Bridge::default())
        .manage(memory::MemoryService::default())
        .manage(agents::AgentsInit::default())
        .invoke_handler(tauri::generate_handler![
            cloud_session::cloud_session,
            legacy::legacy_workspace_documents,
            connectivity::connectivity_save,
            connectivity::connectivity_forget,
            connectivity::connectivity_ai,
            connectivity::connectivity_calendar,
            bridge::bridge_start,
            memory::memory_import,
            memory::memory_search,
            memory::memory_index_semantic,
            memory::memory_semantic,
            memory::memory_thread,
            memory::memory_file,
            memory::memory_summary,
            memory::memory_collection,
            memory::memory_membership,
            memory::memory_promote,
            memory::memory_remove,
            memory::memory_remove_source,
            memory::memory_grant,
            memory::memory_grants,
            memory::memory_revoke,
            bridge::bridge_stop,
            bridge::bridge_status,
            bridge::bridge_review,
            db_open,
            db_list_workspaces,
            db_put_workspace,
            db_list,
            db_put_many,
            db_delete_many,
            db_count,
            db_put_attachment,
            db_get_attachment,
            db_put_activity,
            db_list_activity,
            backup_write,
            backup_list,
            backup_read,
            backup_delete,
            take_pending_capture,
            db_put_page_version,
            db_list_page_versions,
            net_fetch_text,
            net_fetch_image,
            os_notify,
            capture_done,
            db_read_cache,
            db_write_cache,
            set_background_mode,
            agents::agents_board,
            agents::agents_add,
            agents::agents_reply,
            agents::agents_set,
            agents::agents_dismiss,
            agents::agents_attachment,
            agents::agents_thread_send,
            agents::agents_thread_show,
            agents::agents_workflow_answer,
            agents::agents_api_configure,
            agents::agents_api_token,
            agents::agents_tailscale,
            agents::agents_machine_add,
            agents::agents_machine_remove,
            agents::agents_remote_reply
        ])
        .run(tauri::generate_context!())
        .expect("error while running Base");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn data_and_backup_files_are_owner_only() {
        use std::os::unix::fs::PermissionsExt;
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("data").join("backups");
        private_dir(&dir).unwrap();
        private_dir(&dir.parent().unwrap().to_path_buf()).unwrap();
        let mode = |p: &std::path::Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&dir), 0o700);
        let (tmp, path) = (dir.join("b.json.tmp"), dir.join("b.json"));
        write_private(&tmp, &path, b"{}").unwrap();
        assert_eq!(mode(&path), 0o600);
        assert!(!tmp.exists());
        // Overwriting an existing, wider file via rename still ends up owner-only.
        write_private(&tmp, &path, b"{\"a\":1}").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"{\"a\":1}");
        assert_eq!(mode(&path), 0o600);
    }
}
