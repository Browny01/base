//! SQLite persistence for the desktop app.
//!
//! Phase 1 stores each record as JSON alongside indexed columns. Specialised
//! columns, FTS5 and the relationship table arrive with later migrations
//! (docs/DATA_MODEL.md). Table names are checked against an allowlist; all
//! values are bound parameters.

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use std::path::Path;

const TABLES: &[&str] = &[
    "tasks", "pages", "captures", "relations", "tags", "projects", "milestones", "events", "timeEntries", "syncedBlocks",
    "areas", "calendars", "goals", "habits", "habitLogs", "routines", "collections", "dbRecords",
    "people", "interactions", "opportunities", "skills", "learningItems", "accounts", "transactions", "budgets", "recurring",
    "savingsGoals", "resources",
];

/// Ordered, append-only migrations. Index + 1 is the schema version.
const MIGRATIONS: &[&str] = &[
    // v1
    "CREATE TABLE workspaces (
        id TEXT PRIMARY KEY,
        updated_at INTEGER NOT NULL,
        data TEXT NOT NULL
     );
     CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX tasks_workspace ON tasks(workspace_id);
     CREATE TABLE pages (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX pages_workspace ON pages(workspace_id);
     CREATE TABLE captures (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX captures_workspace ON captures(workspace_id);",
    // v2: relations, tags, attachments, activity, backup index
    "CREATE TABLE relations (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX relations_workspace ON relations(workspace_id);
     CREATE TABLE tags (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX tags_workspace ON tags(workspace_id);
     CREATE TABLE attachments (
        id TEXT PRIMARY KEY,
        mime TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        data BLOB NOT NULL
     );
     CREATE TABLE activity (
        id TEXT PRIMARY KEY,
        entity_id TEXT NOT NULL,
        at INTEGER NOT NULL,
        data TEXT NOT NULL
     );
     CREATE INDEX activity_entity ON activity(entity_id, at);
     CREATE TABLE backups (
        id TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        meta TEXT NOT NULL
     );",
    // v3: projects, milestones, calendar events, time entries, synced blocks, page versions
    "CREATE TABLE projects (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX projects_workspace ON projects(workspace_id);
     CREATE TABLE milestones (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX milestones_workspace ON milestones(workspace_id);
     CREATE TABLE events (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX events_workspace ON events(workspace_id);
     CREATE TABLE timeEntries (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX timeEntries_workspace ON timeEntries(workspace_id);
     CREATE TABLE syncedBlocks (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX syncedBlocks_workspace ON syncedBlocks(workspace_id);
     CREATE TABLE page_versions (
        id TEXT PRIMARY KEY,
        page_id TEXT NOT NULL,
        at INTEGER NOT NULL,
        data TEXT NOT NULL
     );
     CREATE INDEX page_versions_page ON page_versions(page_id, at);",
    // v4: startup snapshot per workspace (a cache; tables stay authoritative)
    "CREATE TABLE workspace_cache (
        workspace_id TEXT PRIMARY KEY,
        json TEXT NOT NULL
     );",
    // v5: areas and overlay calendars
    "CREATE TABLE areas (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX areas_workspace ON areas(workspace_id);
     CREATE TABLE calendars (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX calendars_workspace ON calendars(workspace_id);",
    // v6: goals, habits, habit logs and routines
    "CREATE TABLE goals (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX goals_workspace ON goals(workspace_id);
     CREATE TABLE habits (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX habits_workspace ON habits(workspace_id);
     CREATE TABLE habitLogs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX habitLogs_workspace ON habitLogs(workspace_id);
     CREATE TABLE routines (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX routines_workspace ON routines(workspace_id);",
    // v7: custom databases
    "CREATE TABLE collections (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX collections_workspace ON collections(workspace_id);
     CREATE TABLE dbRecords (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX dbRecords_workspace ON dbRecords(workspace_id);",
    // v8: people, learning, finance, resources
    "CREATE TABLE people (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX people_workspace ON people(workspace_id);
     CREATE TABLE interactions (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX interactions_workspace ON interactions(workspace_id);
     CREATE TABLE opportunities (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX opportunities_workspace ON opportunities(workspace_id);
     CREATE TABLE skills (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX skills_workspace ON skills(workspace_id);
     CREATE TABLE learningItems (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX learningItems_workspace ON learningItems(workspace_id);
     CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX accounts_workspace ON accounts(workspace_id);
     CREATE TABLE transactions (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX transactions_workspace ON transactions(workspace_id);
     CREATE TABLE budgets (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX budgets_workspace ON budgets(workspace_id);
     CREATE TABLE recurring (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX recurring_workspace ON recurring(workspace_id);
     CREATE TABLE savingsGoals (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX savingsGoals_workspace ON savingsGoals(workspace_id);
     CREATE TABLE resources (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        data TEXT NOT NULL
     );
     CREATE INDEX resources_workspace ON resources(workspace_id);",
];

pub struct Db {
    conn: Connection,
}

fn check_table(table: &str) -> Result<&'static str, String> {
    TABLES
        .iter()
        .copied()
        .find(|t| *t == table)
        .ok_or_else(|| format!("unknown table: {table}"))
}

fn str_field<'a>(v: &'a Value, key: &str) -> Result<&'a str, String> {
    v.get(key).and_then(Value::as_str).ok_or_else(|| format!("record missing string field `{key}`"))
}

impl Db {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let conn = Connection::open(path)?;
        Self::init(conn)
    }

    pub fn open_readonly(path: &Path) -> rusqlite::Result<Self> {
        let conn = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        conn.busy_timeout(std::time::Duration::from_secs(2))?;
        Ok(Self { conn })
    }

    #[cfg(test)]
    pub fn open_in_memory() -> rusqlite::Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(mut conn: Connection) -> rusqlite::Result<Self> {
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;",
        )?;
        let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        for (i, sql) in MIGRATIONS.iter().enumerate().skip(version as usize) {
            let tx = conn.transaction()?;
            tx.execute_batch(sql)?;
            tx.pragma_update(None, "user_version", (i + 1) as i64)?;
            tx.commit()?;
        }
        Ok(Self { conn })
    }

    pub fn list_workspaces(&self) -> rusqlite::Result<Vec<Value>> {
        let mut stmt = self.conn.prepare_cached("SELECT data FROM workspaces")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.map(|r| r.map(|s| serde_json::from_str(&s).unwrap_or(Value::Null))).collect()
    }

    pub fn put_workspace(&mut self, ws: &Value) -> Result<(), String> {
        let id = str_field(ws, "id")?;
        let updated = ws.get("updatedAt").and_then(Value::as_i64).unwrap_or(0);
        self.conn
            .execute(
                "INSERT INTO workspaces (id, updated_at, data) VALUES (?1, ?2, ?3)
                 ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, data = excluded.data",
                params![id, updated, ws.to_string()],
            )
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    pub fn list(&self, table: &str, workspace_id: &str) -> Result<Vec<Value>, String> {
        let t = check_table(table)?;
        let mut stmt = self
            .conn
            .prepare_cached(&format!("SELECT data FROM {t} WHERE workspace_id = ?1"))
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([workspace_id], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        rows.map(|r| {
            r.map_err(|e| e.to_string())
                .and_then(|s| serde_json::from_str(&s).map_err(|e| e.to_string()))
        })
        .collect()
    }

    pub fn bridge_get(&self, table: &str, workspace: &str, id: &str) -> Result<Option<Value>, String> {
        let table = check_table(table)?;
        let query = format!("SELECT data FROM {table} WHERE workspace_id=?1 AND id=?2");
        let data: Option<String> = self.conn.query_row(&query, params![workspace, id], |row| row.get(0))
            .optional().map_err(|e| e.to_string())?;
        data.map(|text| serde_json::from_str(&text).map_err(|e| e.to_string())).transpose()
    }

    pub fn bridge_search(&self, table: &str, workspace: &str, query: &str) -> Result<Vec<Value>, String> {
        let (table, field) = match table {
            "tasks" => ("tasks", "notes"),
            "pages" => ("pages", "content"),
            _ => return Err("Unsupported Bridge search table.".into()),
        };
        let sql = format!("SELECT data FROM {table} WHERE workspace_id=?1 AND deleted_at IS NULL
            AND COALESCE(json_extract(data,'$.private'), 0)=0
            AND (instr(lower(json_extract(data,'$.title')),?2)>0 OR instr(lower(json_extract(data,'$.{field}')),?2)>0)
            ORDER BY updated_at DESC LIMIT 30");
        let mut statement = self.conn.prepare_cached(&sql).map_err(|e| e.to_string())?;
        let rows = statement.query_map(params![workspace,query], |row| row.get::<_, String>(0)).map_err(|e| e.to_string())?;
        rows.map(|row| serde_json::from_str(&row.map_err(|e| e.to_string())?).map_err(|e| e.to_string())).collect()
    }

    /// Upserts all records in one transaction.
    pub fn put_many(&mut self, table: &str, records: &[Value]) -> Result<(), String> {
        let t = check_table(table)?;
        let tx = self.conn.transaction().map_err(|e| e.to_string())?;
        {
            let mut stmt = tx
                .prepare_cached(&format!(
                    "INSERT INTO {t} (id, workspace_id, updated_at, deleted_at, data) VALUES (?1, ?2, ?3, ?4, ?5)
                     ON CONFLICT(id) DO UPDATE SET workspace_id = excluded.workspace_id,
                       updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, data = excluded.data"
                ))
                .map_err(|e| e.to_string())?;
            for r in records {
                stmt.execute(params![
                    str_field(r, "id")?,
                    str_field(r, "workspaceId")?,
                    r.get("updatedAt").and_then(Value::as_i64).unwrap_or(0),
                    r.get("deletedAt").and_then(Value::as_i64),
                    r.to_string()
                ])
                .map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn delete_many(&mut self, table: &str, ids: &[String]) -> Result<(), String> {
        let t = check_table(table)?;
        let tx = self.conn.transaction().map_err(|e| e.to_string())?;
        {
            let mut stmt = tx
                .prepare_cached(&format!("DELETE FROM {t} WHERE id = ?1"))
                .map_err(|e| e.to_string())?;
            for id in ids {
                stmt.execute([id]).map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn count(&self, table: &str, workspace_id: &str) -> Result<i64, String> {
        let t = check_table(table)?;
        self.conn
            .query_row(&format!("SELECT COUNT(*) FROM {t} WHERE workspace_id = ?1"), [workspace_id], |r| r.get(0))
            .optional()
            .map(|v| v.unwrap_or(0))
            .map_err(|e| e.to_string())
    }
}

impl Db {
    pub fn put_attachment(&mut self, id: &str, mime: &str, data: &[u8]) -> Result<(), String> {
        if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("attachment id must be a SHA-256 hex digest".into());
        }
        self.conn
            .execute(
                "INSERT OR IGNORE INTO attachments (id, mime, created_at, data) VALUES (?1, ?2, strftime('%s','now') * 1000, ?3)",
                params![id, mime, data],
            )
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    pub fn get_attachment(&self, id: &str) -> Result<Option<(String, Vec<u8>)>, String> {
        self.conn
            .query_row("SELECT mime, data FROM attachments WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()
            .map_err(|e| e.to_string())
    }

    pub fn put_activity(&mut self, rows: &[Value]) -> Result<(), String> {
        let tx = self.conn.transaction().map_err(|e| e.to_string())?;
        {
            let mut stmt = tx
                .prepare_cached("INSERT OR REPLACE INTO activity (id, entity_id, at, data) VALUES (?1, ?2, ?3, ?4)")
                .map_err(|e| e.to_string())?;
            for r in rows {
                stmt.execute(params![str_field(r, "id")?, str_field(r, "entityId")?, r.get("at").and_then(Value::as_i64).unwrap_or(0), r.to_string()])
                    .map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn list_activity(&self, entity_id: &str, limit: i64) -> Result<Vec<Value>, String> {
        let mut stmt = self
            .conn
            .prepare_cached("SELECT data FROM activity WHERE entity_id = ?1 ORDER BY at DESC LIMIT ?2")
            .map_err(|e| e.to_string())?;
        let rows = stmt.query_map(params![entity_id, limit], |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?;
        rows.map(|r| r.map_err(|e| e.to_string()).and_then(|s| serde_json::from_str(&s).map_err(|e| e.to_string())))
            .collect()
    }

    pub fn put_page_version(&mut self, v: &Value) -> Result<(), String> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO page_versions (id, page_id, at, data) VALUES (?1, ?2, ?3, ?4)",
                params![str_field(v, "id")?, str_field(v, "pageId")?, v.get("at").and_then(Value::as_i64).unwrap_or(0), v.to_string()],
            )
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    pub fn list_page_versions(&self, page_id: &str, limit: i64) -> Result<Vec<Value>, String> {
        let mut stmt = self
            .conn
            .prepare_cached("SELECT data FROM page_versions WHERE page_id = ?1 ORDER BY at DESC LIMIT ?2")
            .map_err(|e| e.to_string())?;
        let rows = stmt.query_map(params![page_id, limit], |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?;
        rows.map(|r| r.map_err(|e| e.to_string()).and_then(|s| serde_json::from_str(&s).map_err(|e| e.to_string())))
            .collect()
    }

    pub fn read_cache(&self, workspace_id: &str) -> Result<Option<String>, String> {
        self.conn
            .query_row("SELECT json FROM workspace_cache WHERE workspace_id = ?1", [workspace_id], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())
    }

    pub fn write_cache(&mut self, workspace_id: &str, json: &str) -> Result<(), String> {
        self.conn
            .execute("INSERT OR REPLACE INTO workspace_cache (workspace_id, json) VALUES (?1, ?2)", params![workspace_id, json])
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    pub fn put_backup_meta(&mut self, meta: &Value) -> Result<(), String> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO backups (id, created_at, meta) VALUES (?1, ?2, ?3)",
                params![str_field(meta, "id")?, meta.get("createdAt").and_then(Value::as_i64).unwrap_or(0), meta.to_string()],
            )
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    pub fn list_backup_meta(&self) -> Result<Vec<Value>, String> {
        let mut stmt = self.conn.prepare_cached("SELECT meta FROM backups ORDER BY created_at DESC").map_err(|e| e.to_string())?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?;
        rows.map(|r| r.map_err(|e| e.to_string()).and_then(|s| serde_json::from_str(&s).map_err(|e| e.to_string())))
            .collect()
    }

    pub fn delete_backup_meta(&mut self, id: &str) -> Result<(), String> {
        self.conn.execute("DELETE FROM backups WHERE id = ?1", [id]).map(|_| ()).map_err(|e| e.to_string())
    }
}

/// Backup ids become file names: allow only the characters newId() produces.
pub fn safe_id(id: &str) -> Result<&str, String> {
    if !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric()) {
        Ok(id)
    } else {
        Err("invalid id".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn task(id: &str, ws: &str) -> Value {
        json!({ "id": id, "workspaceId": ws, "title": id, "updatedAt": 1, "deletedAt": null })
    }

    #[test]
    fn migrates_and_round_trips() {
        let mut db = Db::open_in_memory().unwrap();
        db.put_many("tasks", &[task("a", "w1"), task("b", "w1"), task("c", "w2")]).unwrap();
        assert_eq!(db.count("tasks", "w1").unwrap(), 2);
        let mut ids: Vec<String> = db.list("tasks", "w1").unwrap().iter().map(|v| v["id"].as_str().unwrap().to_string()).collect();
        ids.sort();
        assert_eq!(ids, vec!["a", "b"]);
        db.put_many("tasks", &[json!({ "id": "a", "workspaceId": "w1", "title": "renamed", "updatedAt": 2 })]).unwrap();
        assert_eq!(db.list("tasks", "w1").unwrap().iter().find(|v| v["id"] == "a").unwrap()["title"], "renamed");
        db.delete_many("tasks", &["a".into()]).unwrap();
        assert_eq!(db.count("tasks", "w1").unwrap(), 1);
    }

    #[test]
    fn stores_attachments_activity_and_backup_meta() {
        let mut db = Db::open_in_memory().unwrap();
        let id = "a".repeat(64);
        db.put_attachment(&id, "image/png", &[1, 2, 3]).unwrap();
        db.put_attachment(&id, "image/png", &[9]).unwrap(); // content-addressed: first write wins
        assert_eq!(db.get_attachment(&id).unwrap().unwrap().1, vec![1, 2, 3]);
        assert!(db.put_attachment("../etc", "x", &[]).is_err());
        db.put_activity(&[json!({"id": "1", "entityId": "p", "at": 1, "label": "Created"}), json!({"id": "2", "entityId": "p", "at": 2, "label": "Edit"})]).unwrap();
        assert_eq!(db.list_activity("p", 10).unwrap()[0]["label"], "Edit");
        db.put_backup_meta(&json!({"id": "b1", "createdAt": 5})).unwrap();
        assert_eq!(db.list_backup_meta().unwrap().len(), 1);
        db.delete_backup_meta("b1").unwrap();
        assert!(db.list_backup_meta().unwrap().is_empty());
        assert!(safe_id("abc123").is_ok() && safe_id("../x").is_err());
    }

    #[test]
    fn v3_tables_and_page_versions() {
        let mut db = Db::open_in_memory().unwrap();
        for t in ["projects", "milestones", "events", "timeEntries", "syncedBlocks", "areas", "calendars", "goals", "habits", "habitLogs", "routines", "collections", "dbRecords",
            "people", "interactions", "opportunities", "skills", "learningItems", "accounts", "transactions", "budgets", "recurring", "savingsGoals", "resources"] {
            db.put_many(t, &[task(&format!("{t}1"), "w")]).unwrap();
            assert_eq!(db.count(t, "w").unwrap(), 1, "{t}");
        }
        db.put_page_version(&json!({"id": "v1", "pageId": "p", "at": 1})).unwrap();
        db.put_page_version(&json!({"id": "v2", "pageId": "p", "at": 2})).unwrap();
        assert_eq!(db.list_page_versions("p", 10).unwrap()[0]["id"], "v2");
        assert!(db.read_cache("w").unwrap().is_none());
        db.write_cache("w", "{}").unwrap();
        db.write_cache("w", "{\"v\":1}").unwrap();
        assert_eq!(db.read_cache("w").unwrap().unwrap(), "{\"v\":1}");
    }

    #[test]
    fn rejects_unknown_tables() {
        let mut db = Db::open_in_memory().unwrap();
        assert!(db.list("sqlite_master", "x").is_err());
        assert!(db.put_many("tasks; DROP TABLE tasks", &[]).is_err());
    }

    #[test]
    fn reopening_does_not_rerun_migrations() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.sqlite3");
        {
            let mut db = Db::open(&path).unwrap();
            db.put_many("pages", &[task("p", "w")]).unwrap();
        }
        let db = Db::open(&path).unwrap();
        assert_eq!(db.count("pages", "w").unwrap(), 1);
    }
}
