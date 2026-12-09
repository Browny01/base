use rusqlite::{Connection, OpenFlags};
use serde_json::Value;
use tauri::{AppHandle, Manager};

#[tauri::command]
pub fn legacy_workspace_documents(app: AppHandle) -> Result<Vec<Value>, String> {
    let current = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let path = current
        .with_file_name("app.base.personal.desktop")
        .join("base.sqlite3");
    if !path.is_file() {
        return Err(
            "No legacy Base database was found. You can also import a legacy JSON export.".into(),
        );
    }
    let connection = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| e.to_string())?;
    let mut query = connection
        .prepare("SELECT document FROM workspaces ORDER BY scope LIMIT 100")
        .map_err(|_| "The old database does not have the expected Base workspace format.")?;
    let mut rows = query.query([]).map_err(|e| e.to_string())?;
    let mut output = Vec::new();
    let mut total = 0;
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let bytes = row.get_ref(0).map_err(|e| e.to_string())?;
        let json = bytes.as_str().map_err(|e| e.to_string())?;
        total += json.len();
        if total > 50_000_000 {
            return Err("Legacy workspace exceeds the 50 MB import limit.".into());
        }
        let data: Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
        let Some(entries) = data.as_object() else {
            return Err("A legacy workspace has an invalid data document.".into());
        };
        let allowed = [
            "wikiFolders",
            "wikiPages",
            "tasks",
            "projects",
            "projectNotes",
            "schoolNotes",
            "projectDocuments",
            "milestones",
            "calendarEvents",
        ];
        let mut migrated = serde_json::Map::new();
        let mut omitted = serde_json::Map::new();
        for (key, value) in entries {
            if key == "wikiPages" {
                let pages = value.as_array().ok_or("Invalid legacy wiki pages.")?;
                let safe: Vec<_> = pages
                    .iter()
                    .filter(|page| page["locked"] != true)
                    .cloned()
                    .collect();
                if safe.len() != pages.len() {
                    omitted.insert(
                        "locked wiki pages".into(),
                        Value::from(pages.len() - safe.len()),
                    );
                }
                migrated.insert(key.clone(), Value::Array(safe));
            } else if allowed.contains(&key.as_str()) {
                migrated.insert(key.clone(), value.clone());
            } else if let Some(items) = value.as_array().filter(|items| !items.is_empty()) {
                omitted.insert(key.clone(), Value::from(items.len()));
            }
        }
        migrated.insert("omitted".into(), Value::Object(omitted));
        output.push(Value::Object(migrated));
    }
    Ok(output)
}
