mod db;

use db::Db;
use serde_json::Value;
use std::sync::Mutex;
use tauri::{Manager, State};

type DbState = Mutex<Option<Db>>;

fn with_db<T>(state: &State<DbState>, f: impl FnOnce(&mut Db) -> Result<T, String>) -> Result<T, String> {
    let mut guard = state.lock().map_err(|_| "database lock poisoned".to_string())?;
    let db = guard.as_mut().ok_or("database not open")?;
    f(db)
}

#[tauri::command]
fn db_open(app: tauri::AppHandle, state: State<DbState>) -> Result<(), String> {
    let mut guard = state.lock().map_err(|_| "database lock poisoned".to_string())?;
    if guard.is_some() {
        return Ok(());
    }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    *guard = Some(Db::open(&dir.join("base.sqlite3")).map_err(|e| e.to_string())?);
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
fn db_put_many(state: State<DbState>, table: String, records: Vec<Value>) -> Result<(), String> {
    with_db(&state, |db| db.put_many(&table, &records))
}

#[tauri::command]
fn db_delete_many(state: State<DbState>, table: String, ids: Vec<String>) -> Result<(), String> {
    with_db(&state, |db| db.delete_many(&table, &ids))
}

#[tauri::command]
fn db_count(state: State<DbState>, table: String, workspace_id: String) -> Result<i64, String> {
    with_db(&state, |db| db.count(&table, &workspace_id))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage::<DbState>(Mutex::new(None))
        .invoke_handler(tauri::generate_handler![
            db_open,
            db_list_workspaces,
            db_put_workspace,
            db_list,
            db_put_many,
            db_delete_many,
            db_count
        ])
        .run(tauri::generate_context!())
        .expect("error while running Base");
}
