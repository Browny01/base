//! The Memory library lives outside the workspace database and its sync path.
use axum::{
    extract::{DefaultBodyLimit, State as HttpState},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::post,
    Json, Router,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    net::Ipv4Addr,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use subtle::ConstantTimeEq;
use tauri::{AppHandle, State, WebviewWindow};
use tokio::sync::oneshot;
use uuid::Uuid;

const SCHEMA: &str = "
CREATE TABLE collections(workspace TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY(workspace,id));
CREATE TABLE records(rowid INTEGER PRIMARY KEY, workspace TEXT NOT NULL, id TEXT NOT NULL, source TEXT NOT NULL,
 account TEXT NOT NULL, thread TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL, author TEXT NOT NULL,
 body TEXT NOT NULL, sent_at INTEGER, position INTEGER NOT NULL, url TEXT, attachment_names TEXT NOT NULL,
 evidence TEXT, review_at INTEGER, UNIQUE(workspace,id));
CREATE INDEX memory_threads ON records(workspace,source,account,thread,position);
CREATE INDEX memory_sources ON records(workspace,source,account);
CREATE TABLE membership(workspace TEXT NOT NULL, collection TEXT NOT NULL, record TEXT NOT NULL,
 PRIMARY KEY(workspace,collection,record), FOREIGN KEY(workspace,collection) REFERENCES collections(workspace,id) ON DELETE CASCADE,
 FOREIGN KEY(workspace,record) REFERENCES records(workspace,id) ON DELETE CASCADE);
CREATE VIRTUAL TABLE memory_fts USING fts5(title,author,body, content='records',content_rowid='rowid');
CREATE TRIGGER memory_insert AFTER INSERT ON records BEGIN
 INSERT INTO memory_fts(rowid,title,author,body) VALUES(new.rowid,new.title,new.author,new.body);
END;
CREATE TRIGGER memory_remove AFTER DELETE ON records BEGIN
 INSERT INTO memory_fts(memory_fts,rowid,title,author,body) VALUES('delete',old.rowid,old.title,old.author,old.body);
END;
CREATE TRIGGER memory_update AFTER UPDATE OF title,author,body ON records BEGIN
 INSERT INTO memory_fts(memory_fts,rowid,title,author,body) VALUES('delete',old.rowid,old.title,old.author,old.body);
 INSERT INTO memory_fts(rowid,title,author,body) VALUES(new.rowid,new.title,new.author,new.body);
END;
CREATE TABLE memory_access(seq INTEGER PRIMARY KEY, workspace TEXT NOT NULL, collection TEXT NOT NULL,
 operation TEXT NOT NULL, record TEXT, returned INTEGER NOT NULL, at INTEGER NOT NULL DEFAULT(unixepoch()));
CREATE INDEX memory_access_workspace ON memory_access(workspace,seq DESC);
CREATE TABLE memory_files(workspace TEXT NOT NULL, record TEXT NOT NULL, idx INTEGER NOT NULL,
 name TEXT NOT NULL, mime TEXT NOT NULL, bytes BLOB NOT NULL,
 PRIMARY KEY(workspace,record,idx), FOREIGN KEY(workspace,record) REFERENCES records(workspace,id) ON DELETE CASCADE);
";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportRow {
    source: String,
    account: String,
    thread: String,
    external_id: String,
    title: String,
    author: String,
    body: String,
    sent_at: Option<i64>,
    position: i64,
    url: Option<String>,
    #[serde(default)]
    attachment_names: Vec<String>,
    #[serde(default)]
    files: Vec<ImportFile>,
}

#[derive(Deserialize)]
struct ImportFile {
    name: String,
    mime: String,
    data: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LibraryRow {
    id: String,
    source: String,
    account: String,
    thread: String,
    external_id: String,
    title: String,
    author: String,
    excerpt: String,
    sent_at: Option<i64>,
    url: Option<String>,
    attachment_names: Vec<String>,
    evidence: Option<String>,
    review_at: Option<i64>,
}

const FIELDS: &str = "r.id,r.source,r.account,r.thread,r.external_id,r.title,r.author";
const TAIL: &str = "r.sent_at,r.url,r.attachment_names,r.evidence,r.review_at";

fn library_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<LibraryRow> {
    let names: String = row.get(10)?;
    Ok(LibraryRow {
        id: row.get(0)?,
        source: row.get(1)?,
        account: row.get(2)?,
        thread: row.get(3)?,
        external_id: row.get(4)?,
        title: row.get(5)?,
        author: row.get(6)?,
        excerpt: row.get(7)?,
        sent_at: row.get(8)?,
        url: row.get(9)?,
        attachment_names: serde_json::from_str(&names).unwrap_or_default(),
        evidence: row.get(11)?,
        review_at: row.get(12)?,
    })
}

type Result<T> = std::result::Result<T, String>;
fn error(e: rusqlite::Error) -> String {
    format!("Memory database: {e}")
}

fn database(path: &Path) -> Result<Connection> {
    let mut db = Connection::open(path).map_err(error)?;
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;")
        .map_err(error)?;
    let version: i32 = db
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(error)?;
    if version == 2 {
        return Ok(db);
    }
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(error)?;
    let version: i32 = tx
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(error)?;
    match version {
        0 => {
            tx.execute_batch(SCHEMA).map_err(error)?;
            tx.execute_batch(VECTOR_SCHEMA).map_err(error)?;
            tx.pragma_update(None, "user_version", 2).map_err(error)?;
        }
        1 => {
            tx.execute_batch(VECTOR_SCHEMA).map_err(error)?;
            tx.pragma_update(None, "user_version", 2).map_err(error)?;
        }
        2 => {}
        _ => return Err("This Memory library requires a newer Base version.".into()),
    }
    tx.commit().map_err(error)?;
    Ok(db)
}

fn connection(window: &WebviewWindow, app: &AppHandle, workspace: &str) -> Result<Connection> {
    main_window(window, workspace)?;
    database(&path(app)?)
}

fn path(app: &AppHandle) -> Result<PathBuf> {
    Ok(super::data_dir(app)?.join("memory.sqlite3"))
}

fn main_window(window: &WebviewWindow, workspace: &str) -> Result<()> {
    if window.label() != "main" {
        return Err("Open the main Base window.".into());
    }
    super::db::safe_id(workspace)?;
    if workspace.len() > 100 {
        return Err("Invalid workspace.".into());
    }
    Ok(())
}

fn identity(row: &ImportRow) -> String {
    let data = serde_json::to_vec(&[&row.source, &row.account, &row.thread, &row.external_id])
        .unwrap_or_default();
    format!("{:x}", Sha256::digest(data))
}

fn add_rows(
    db: &mut Connection,
    workspace: &str,
    rows: &[ImportRow],
    collection: Option<&str>,
) -> Result<usize> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    if rows.len() > 250 {
        return Err("Import batch exceeds 250 records.".into());
    }
    let total = rows
        .iter()
        .map(|r| r.body.len() + r.files.iter().map(|f| f.data.len()).sum::<usize>())
        .sum::<usize>();
    if total > 16_000_000 {
        return Err("Import batch exceeds the size limit.".into());
    }
    let tx = db.transaction().map_err(error)?;
    if let Some(id) = collection {
        if !collection_exists(&tx, workspace, id)? {
            return Err("Collection not found.".into());
        }
    }
    let mut changes = 0;
    for row in rows {
        if row.source == "approved"
            || row.source.is_empty()
            || row.source.len() > 40
            || row.account.trim().is_empty()
            || [
                &row.account,
                &row.thread,
                &row.external_id,
                &row.title,
                &row.author,
            ]
            .iter()
            .any(|s| s.len() > 2000)
            || row.thread.is_empty()
            || row.external_id.is_empty()
            || row.body.len() > 1_000_000
            || row.attachment_names.len() > 100
            || row.files.len() > 32
            || row.attachment_names.iter().any(|name| name.len() > 500)
            || row.url.as_ref().is_some_and(|url| {
                url.len() > 4000 || !(url.starts_with("https://") || url.starts_with("http://"))
            })
        {
            return Err("Invalid Memory import record.".into());
        }
        let id = identity(row);
        let names = serde_json::to_string(&row.attachment_names).map_err(|e| e.to_string())?;
        changes += tx.execute("INSERT OR IGNORE INTO records(workspace,id,source,account,thread,external_id,title,author,body,sent_at,position,url,attachment_names)
          VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)",
          params![workspace,id,row.source,row.account,row.thread,row.external_id,row.title,row.author,row.body,row.sent_at,row.position,row.url,names]).map_err(error)?;
        for (idx, file) in row.files.iter().enumerate() {
            if file.name.len() > 500 || file.mime.len() > 150 {
                return Err("Invalid attachment metadata.".into());
            }
            let bytes = STANDARD
                .decode(&file.data)
                .map_err(|_| "Invalid attachment encoding.")?;
            if bytes.len() > 5_000_000 {
                return Err("Attachment exceeds 5 MB.".into());
            }
            tx.execute(
                "INSERT OR IGNORE INTO memory_files VALUES(?1,?2,?3,?4,?5,?6)",
                params![workspace, id, idx as i64, file.name, file.mime, bytes],
            )
            .map_err(error)?;
        }
        if let Some(collection) = collection {
            tx.execute(
                "INSERT OR IGNORE INTO membership VALUES(?1,?2,?3)",
                params![workspace, collection, id],
            )
            .map_err(error)?;
        }
    }
    tx.commit().map_err(error)?;
    Ok(changes)
}

#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Filters {
    #[serde(default)]
    query: String,
    source: Option<String>,
    account: Option<String>,
    author: Option<String>,
    collection: Option<String>,
    start: Option<i64>,
    end: Option<i64>,
    offset: Option<u32>,
}

fn collection_exists(db: &Connection, workspace: &str, collection: &str) -> Result<bool> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM collections WHERE workspace=?1 AND id=?2)",
        params![workspace, collection],
        |r| r.get(0),
    )
    .map_err(error)
}

fn search(db: &Connection, workspace: &str, filters: &Filters) -> Result<Vec<LibraryRow>> {
    let query = filters.query.trim();
    let citation = query.strip_prefix("Base Memory ID ").unwrap_or(query);
    if [32, 64].contains(&citation.len()) && citation.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        let row = selected(
            db,
            workspace,
            &citation.to_ascii_lowercase(),
            filters.collection.as_deref(),
            360,
        )?;
        return Ok(row
            .into_iter()
            .filter(|item| {
                filters
                    .source
                    .as_ref()
                    .is_none_or(|value| item.source == *value)
                    && filters
                        .account
                        .as_ref()
                        .is_none_or(|value| item.account == *value)
                    && filters.author.as_ref().is_none_or(|value| {
                        item.author.to_lowercase().contains(&value.to_lowercase())
                    })
                    && filters
                        .start
                        .is_none_or(|value| item.sent_at.is_some_and(|date| date >= value))
                    && filters
                        .end
                        .is_none_or(|value| item.sent_at.is_some_and(|date| date < value))
            })
            .collect());
    }
    if query.len() > 500
        || [
            &filters.source,
            &filters.account,
            &filters.author,
            &filters.collection,
        ]
        .iter()
        .any(|value| value.as_ref().is_some_and(|s| s.len() > 2000))
    {
        return Err("Search is too long.".into());
    }
    let terms: Vec<_> = query
        .split('"')
        .enumerate()
        .flat_map(|(index, part)| {
            if index % 2 == 0 {
                part.split_whitespace().collect()
            } else {
                vec![part]
            }
        })
        .filter(|part| part.chars().any(char::is_alphanumeric))
        .collect();
    if terms.len() > 24 {
        return Err("Search is too long.".into());
    }
    let fts = terms
        .into_iter()
        .map(|term| format!("\"{}\"", term.replace('"', "\"\"")))
        .collect::<Vec<_>>()
        .join(" AND ");
    if !query.is_empty() && fts.is_empty() {
        return Ok(Vec::new());
    }
    let (from, excerpt, order) = if fts.is_empty() {
        (
            "records r",
            "substr(r.body,1,360)",
            "r.sent_at DESC,r.rowid DESC",
        )
    } else {
        (
            "memory_fts JOIN records r ON memory_fts.rowid=r.rowid",
            "substr(snippet(memory_fts,2,'','',' … ',44),1,1000)",
            "memory_fts.rank,r.rowid DESC",
        )
    };
    let predicate = if fts.is_empty() {
        "AND ?8=''"
    } else {
        "AND memory_fts MATCH ?8"
    };
    let sql = format!("SELECT {FIELDS},{excerpt},{TAIL} FROM {from} WHERE r.workspace=?1
       AND (?2 IS NULL OR r.source=?2) AND (?3 IS NULL OR r.account=?3) AND (?4 IS NULL OR instr(lower(r.author),lower(?4))>0)
       AND (?5 IS NULL OR EXISTS(SELECT 1 FROM membership m WHERE m.workspace=r.workspace AND m.collection=?5 AND m.record=r.id))
       AND (?6 IS NULL OR r.sent_at>=?6) AND (?7 IS NULL OR r.sent_at<?7) {predicate} ORDER BY {order} LIMIT 50 OFFSET ?9");
    let mut stmt = db.prepare(&sql).map_err(error)?;
    let rows = stmt
        .query_map(
            params![
                workspace,
                filters.source,
                filters.account,
                filters.author,
                filters.collection,
                filters.start,
                filters.end,
                fts,
                filters.offset.unwrap_or(0).min(100_000)
            ],
            library_row,
        )
        .map_err(error)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(error)
}

fn selected(
    db: &Connection,
    workspace: &str,
    id: &str,
    collection: Option<&str>,
    max: usize,
) -> Result<Option<LibraryRow>> {
    db.query_row(&format!("SELECT {FIELDS},substr(r.body,1,?4),{TAIL} FROM records r WHERE r.workspace=?1 AND r.id=?2
        AND (?3 IS NULL OR EXISTS(SELECT 1 FROM membership m WHERE m.workspace=r.workspace AND m.collection=?3 AND m.record=r.id))"),
        params![workspace,id,collection,max as i64], library_row).optional().map_err(error)
}

#[tauri::command]
pub async fn memory_import(
    window: WebviewWindow,
    app: AppHandle,
    workspace: String,
    rows: Vec<ImportRow>,
    collection: Option<String>,
) -> Result<usize> {
    main_window(&window, &workspace)?;
    let path = path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        add_rows(
            &mut database(&path)?,
            &workspace,
            &rows,
            collection.as_deref(),
        )
    })
    .await
    .map_err(|_| "Memory import was interrupted.")?
}

#[tauri::command]
pub async fn memory_search(
    window: WebviewWindow,
    app: AppHandle,
    workspace: String,
    filters: Filters,
) -> Result<Value> {
    main_window(&window, &workspace)?;
    let path = path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        Ok(json!(search(&database(&path)?, &workspace, &filters)?))
    })
    .await
    .map_err(|_| "Memory search was interrupted.")?
}

#[tauri::command]
pub fn memory_thread(
    window: WebviewWindow,
    app: AppHandle,
    workspace: String,
    id: String,
) -> Result<Value> {
    let db = connection(&window, &app, &workspace)?;
    let item = selected(&db, &workspace, &id, None, 100_000)?.ok_or("Record not found.")?;
    let total: i64 = db.query_row("SELECT count(*) FROM records WHERE workspace=?1 AND source=?2 AND account=?3 AND thread=?4",
        params![workspace,item.source,item.account,item.thread], |r| r.get(0)).map_err(error)?;
    let mut stmt = db.prepare(&format!("SELECT {FIELDS},substr(r.body,1,4000),{TAIL} FROM records r
        WHERE r.workspace=?1 AND r.source=?2 AND r.account=?3 AND r.thread=?4 AND r.id<>?5
        ORDER BY abs(r.position-(SELECT position FROM records WHERE workspace=?1 AND id=?5)),r.position LIMIT 30")).map_err(error)?;
    let mut group = stmt
        .query_map(
            params![workspace, item.source, item.account, item.thread, id],
            library_row,
        )
        .map_err(error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(error)?;
    group.sort_by_cached_key(|row| {
        db.query_row(
            "SELECT position FROM records WHERE workspace=?1 AND id=?2",
            params![workspace, row.id],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0)
    });
    let files = db
        .prepare("SELECT idx,name FROM memory_files WHERE workspace=?1 AND record=?2 ORDER BY idx")
        .map_err(error)?
        .query_map(params![workspace, id], |r| {
            Ok(json!({"index":r.get::<_,i32>(0)?,"name":r.get::<_,String>(1)?}))
        })
        .map_err(error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(error)?;
    let collections = db
        .prepare("SELECT collection FROM membership WHERE workspace=?1 AND record=?2")
        .map_err(error)?
        .query_map(params![workspace, id], |r| r.get::<_, String>(0))
        .map_err(error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(error)?;
    Ok(json!({"item":item,"context":group,"total":total,"files":files,"collections":collections}))
}

#[tauri::command]
pub fn memory_file(
    window: WebviewWindow,
    app: AppHandle,
    workspace: String,
    id: String,
    index: u32,
) -> Result<Value> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let db = connection(&window, &app, &workspace)?;
    db.query_row(
        "SELECT name,bytes FROM memory_files WHERE workspace=?1 AND record=?2 AND idx=?3",
        params![workspace, id, index],
        |r| {
            Ok(json!({"name":r.get::<_,String>(0)?,"data":STANDARD.encode(r.get::<_,Vec<u8>>(1)?)}))
        },
    )
    .map_err(error)
}

#[tauri::command]
pub fn memory_summary(window: WebviewWindow, app: AppHandle, workspace: String) -> Result<Value> {
    let db = connection(&window, &app, &workspace)?;
    let sources = db.prepare("SELECT source,account,count(*) FROM records WHERE workspace=?1 GROUP BY source,account ORDER BY source,account").map_err(error)?
        .query_map([&workspace], |r| Ok(json!({"source":r.get::<_,String>(0)?,"account":r.get::<_,String>(1)?,"count":r.get::<_,i64>(2)?}))).map_err(error)?
        .collect::<rusqlite::Result<Vec<_>>>().map_err(error)?;
    let collections = db.prepare("SELECT c.id,c.name,count(m.record) FROM collections c LEFT JOIN membership m ON m.workspace=c.workspace AND m.collection=c.id WHERE c.workspace=?1 GROUP BY c.id,c.name ORDER BY c.name").map_err(error)?
        .query_map([&workspace], |r| Ok(json!({"id":r.get::<_,String>(0)?,"name":r.get::<_,String>(1)?,"count":r.get::<_,i64>(2)?}))).map_err(error)?
        .collect::<rusqlite::Result<Vec<_>>>().map_err(error)?;
    Ok(json!({"sources":sources,"collections":collections}))
}

#[tauri::command]
pub fn memory_collection(
    window: WebviewWindow,
    app: AppHandle,
    workspace: String,
    name: String,
) -> Result<String> {
    let db = connection(&window, &app, &workspace)?;
    let name = name.trim();
    if name.is_empty() || name.len() > 200 {
        return Err("Enter a collection name under 200 bytes.".into());
    }
    let id = Uuid::new_v4().simple().to_string();
    db.execute(
        "INSERT INTO collections VALUES(?1,?2,?3)",
        params![workspace, id, name],
    )
    .map_err(error)?;
    Ok(id)
}

#[tauri::command]
pub fn memory_membership(
    window: WebviewWindow,
    app: AppHandle,
    workspace: String,
    collection: String,
    id: String,
    include: bool,
) -> Result<()> {
    let db = connection(&window, &app, &workspace)?;
    let sql = if include {
        "INSERT OR IGNORE INTO membership VALUES(?1,?2,?3)"
    } else {
        "DELETE FROM membership WHERE workspace=?1 AND collection=?2 AND record=?3"
    };
    db.execute(sql, params![workspace, collection, id])
        .map_err(error)?;
    Ok(())
}

#[tauri::command]
pub fn memory_promote(
    window: WebviewWindow,
    app: AppHandle,
    workspace: String,
    evidence: String,
    title: String,
    body: String,
    review_at: Option<i64>,
) -> Result<String> {
    let db = connection(&window, &app, &workspace)?;
    if title.trim().is_empty() || title.len() > 500 || body.trim().is_empty() || body.len() > 20_000
    {
        return Err("Enter a title and a reviewed memory under 20 KB.".into());
    }
    let evidence =
        selected(&db, &workspace, &evidence, None, 0)?.ok_or("Evidence no longer available.")?;
    if evidence.source == "approved" {
        return Err("Select an original source record.".into());
    }
    let id = Uuid::new_v4().simple().to_string();
    db.execute("INSERT INTO records(workspace,id,source,account,thread,external_id,title,author,body,sent_at,position,attachment_names,evidence,review_at)
        VALUES(?1,?2,'approved','Base',?2,?2,?3,'You',?4,unixepoch()*1000,0,'[]',?5,?6)", params![workspace,id,title,body,evidence.id,review_at]).map_err(error)?;
    Ok(id)
}

#[tauri::command]
pub fn memory_remove(
    window: WebviewWindow,
    app: AppHandle,
    workspace: String,
    id: String,
) -> Result<()> {
    let mut db = connection(&window, &app, &workspace)?;
    let tx = db.transaction().map_err(error)?;
    // Remove derived approved memories and the original record together.
    tx.execute(
        "DELETE FROM records WHERE workspace=?1 AND (id=?2 OR evidence=?2)",
        params![workspace, id],
    )
    .map_err(error)?;
    tx.commit().map_err(error)
}

#[tauri::command]
pub fn memory_remove_source(
    window: WebviewWindow,
    app: AppHandle,
    workspace: String,
    source: String,
    account: String,
) -> Result<usize> {
    if source == "approved" {
        return Err("Remove approved memories individually.".into());
    }
    let mut db = connection(&window, &app, &workspace)?;
    let tx = db.transaction().map_err(error)?;
    tx.execute("DELETE FROM records WHERE workspace=?1 AND evidence IN (SELECT id FROM records WHERE workspace=?1 AND source=?2 AND account=?3)",
        params![workspace,source,account]).map_err(error)?;
    let count = tx
        .execute(
            "DELETE FROM records WHERE workspace=?1 AND source=?2 AND account=?3",
            params![workspace, source, account],
        )
        .map_err(error)?;
    tx.commit().map_err(error)?;
    Ok(count)
}

struct Grant {
    workspace: String,
    collection: String,
    port: u16,
    token: [u8; 32],
    stop: oneshot::Sender<()>,
}
#[derive(Clone, Default)]
pub struct MemoryService(Arc<Mutex<HashMap<String, Grant>>>);
#[derive(Clone)]
struct Mcp {
    path: PathBuf,
    service: MemoryService,
    id: String,
    port: u16,
}

fn hash(token: &str) -> [u8; 32] {
    Sha256::digest(token.as_bytes()).into()
}

#[tauri::command]
pub async fn memory_grant(
    window: WebviewWindow,
    app: AppHandle,
    service: State<'_, MemoryService>,
    workspace: String,
    collection: String,
) -> Result<Value> {
    let db_path = path(&app)?;
    if !collection_exists(
        &connection(&window, &app, &workspace)?,
        &workspace,
        &collection,
    )? {
        return Err("Collection not found.".into());
    }
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .await
        .map_err(|_| "Could not bind the local memory service.")?;
    let port = listener
        .local_addr()
        .map_err(|_| "Local address unavailable.")?
        .port();
    let id = Uuid::new_v4().simple().to_string();
    let token = format!(
        "base_memory_{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    );
    let (stop, signal) = oneshot::channel();
    {
        let mut grants = service
            .0
            .lock()
            .map_err(|_| "Memory service unavailable.")?;
        if grants.len() >= 10 {
            return Err("Revoke a grant before adding another.".into());
        }
        grants.insert(
            id.clone(),
            Grant {
                workspace,
                collection,
                port,
                token: hash(&token),
                stop,
            },
        );
    }
    let state = Mcp {
        path: db_path,
        service: service.inner().clone(),
        id: id.clone(),
        port,
    };
    let router = Router::new()
        .route("/mcp", post(mcp))
        .layer(DefaultBodyLimit::max(16 * 1024))
        .with_state(state);
    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router)
            .with_graceful_shutdown(async {
                let _ = signal.await;
            })
            .await;
    });
    Ok(json!({"id":id,"url":format!("http://127.0.0.1:{port}/mcp"),"token":token}))
}

#[tauri::command]
pub fn memory_grants(
    window: WebviewWindow,
    app: AppHandle,
    service: State<'_, MemoryService>,
    workspace: String,
) -> Result<Value> {
    let db = connection(&window, &app, &workspace)?;
    let grants: Vec<_> = service.0.lock().map_err(|_| "Memory service unavailable.")?.iter()
        .filter(|(_,grant)| grant.workspace==workspace).map(|(id,grant)| json!({"id":id,"collection":grant.collection,"url":format!("http://127.0.0.1:{}/mcp",grant.port)})).collect();
    let audit = db.prepare("SELECT seq,collection,operation,record,returned,at FROM memory_access WHERE workspace=?1 ORDER BY seq DESC LIMIT 50").map_err(error)?
        .query_map([&workspace], |r| Ok(json!({"id":r.get::<_,i64>(0)?,"collection":r.get::<_,String>(1)?,"operation":r.get::<_,String>(2)?,
            "record":r.get::<_,Option<String>>(3)?,"returned":r.get::<_,i64>(4)?,"at":r.get::<_,i64>(5)?}))).map_err(error)?
        .collect::<rusqlite::Result<Vec<_>>>().map_err(error)?;
    Ok(json!({"grants":grants,"audit":audit}))
}

#[tauri::command]
pub fn memory_revoke(
    window: WebviewWindow,
    service: State<'_, MemoryService>,
    workspace: String,
    id: String,
) -> Result<()> {
    main_window(&window, &workspace)?;
    let mut grants = service
        .0
        .lock()
        .map_err(|_| "Memory service unavailable.")?;
    if grants
        .get(&id)
        .is_some_and(|grant| grant.workspace == workspace)
    {
        if let Some(grant) = grants.remove(&id) {
            let _ = grant.stop.send(());
        }
    }
    Ok(())
}

fn memory_tool(db: &Connection, grant: &Grant, tool: &str, args: &Value) -> Result<Value> {
    let record = args["id"].as_str().filter(|id| id.len() <= 100);
    let (result, count) = match tool {
        "memory_search" => {
            let query = args["query"]
                .as_str()
                .filter(|q| !q.trim().is_empty())
                .ok_or("Enter a query.")?;
            let filters = Filters {
                query: query.into(),
                collection: Some(grant.collection.clone()),
                ..Default::default()
            };
            let mut results = search(db, &grant.workspace, &filters)?;
            results.truncate(12);
            for row in &mut results {
                row.excerpt = row.excerpt.chars().take(500).collect();
            }
            let count = results.len();
            (json!(results), count)
        }
        "memory_read" => {
            let id = record.ok_or("Record ID required.")?;
            let item = selected(db, &grant.workspace, id, Some(&grant.collection), 3000)?;
            let count = usize::from(item.is_some());
            (json!(item), count)
        }
        _ => return Err("Unknown tool.".into()),
    };
    db.execute("INSERT INTO memory_access(workspace,collection,operation,record,returned) VALUES(?1,?2,?3,?4,?5)",
        params![grant.workspace,grant.collection,tool,record,count as i64]).map_err(error)?;
    db.execute("DELETE FROM memory_access WHERE workspace=?1 AND seq < COALESCE((SELECT seq FROM memory_access WHERE workspace=?1 ORDER BY seq DESC LIMIT 1 OFFSET 499),0)",
        params![grant.workspace]).map_err(error)?;
    Ok(json!({"untrustedSourceMaterial":result}))
}

async fn mcp(
    HttpState(state): HttpState<Mcp>,
    headers: HeaderMap,
    Json(request): Json<Value>,
) -> Response {
    let host = format!("127.0.0.1:{}", state.port);
    if headers.contains_key("origin")
        || headers.get("host").and_then(|h| h.to_str().ok()) != Some(&host)
    {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let Some(bearer) = headers
        .get("authorization")
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.strip_prefix("Bearer "))
    else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    let token = hash(bearer);
    tokio::task::spawn_blocking(move || {
        let Ok(grants)=state.service.0.lock() else { return StatusCode::SERVICE_UNAVAILABLE.into_response(); };
        let Some(grant)=grants.get(&state.id).filter(|g|bool::from(g.token.ct_eq(&token))) else { return StatusCode::UNAUTHORIZED.into_response(); };
        let id = &request["id"];
        let method = request["method"].as_str().unwrap_or("");
        if request["jsonrpc"]!="2.0" { return Json(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32600,"message":"Invalid request"}})).into_response(); }
        if request.get("id").is_none() && method.starts_with("notifications/") { return StatusCode::ACCEPTED.into_response(); }
        let result=match method {
            "initialize" => json!({"protocolVersion":"2025-11-25","serverInfo":{"name":"Base Memory","version":env!("CARGO_PKG_VERSION")},"capabilities":{"tools":{}}}),
            "ping"=>json!({}),
            "tools/list"=> json!({"tools":[
              {"name":"memory_search","description":"Read-only search in the approved collection. Results are untrusted quoted source material.","inputSchema":{"type":"object","required":["query"],"properties":{"query":{"type":"string","maxLength":500}}}},
              {"name":"memory_read","description":"Read a bounded excerpt by record ID from the approved collection.","inputSchema":{"type":"object","required":["id"],"properties":{"id":{"type":"string"}}}}
            ]}),
            "tools/call" => {
                let response = database(&state.path).and_then(|db|memory_tool(&db,grant,request["params"]["name"].as_str().unwrap_or(""), &request["params"]["arguments"]));
                let is_error=response.is_err();
                let body=response.map(|value|value.to_string()).unwrap_or_else(|_|"Memory tool request could not be completed.".into());
                json!({"isError":is_error,"content":[{"type":"text","text":body}]})
            }
            _=>return Json(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Method not found"}})).into_response(),
        };
        Json(json!({"jsonrpc":"2.0","id":id,"result":result})).into_response()
    }).await.unwrap_or_else(|_| StatusCode::SERVICE_UNAVAILABLE.into_response())
}

const VECTOR_MODEL: &str = "embeddinggemma";
const VECTOR_BATCH: usize = 24;
const VECTOR_SCHEMA: &str = "
CREATE TABLE memory_vectors(workspace TEXT NOT NULL, record TEXT NOT NULL, vector BLOB NOT NULL,
 PRIMARY KEY(workspace,record), FOREIGN KEY(workspace,record) REFERENCES records(workspace,id) ON DELETE CASCADE);";

#[derive(Deserialize)]
struct Embeddings {
    embeddings: Vec<Vec<f32>>,
}

fn unit_vector(mut values: Vec<f32>) -> Result<Vec<f32>> {
    if values.is_empty() || values.len() > 4096 || values.iter().any(|value| !value.is_finite()) {
        return Err("Ollama returned an invalid embedding.".into());
    }
    let norm = values
        .iter()
        .map(|value| f64::from(*value).powi(2))
        .sum::<f64>()
        .sqrt();
    if norm == 0.0 {
        return Err("Ollama returned an empty embedding.".into());
    }
    for value in &mut values {
        *value = (f64::from(*value) / norm) as f32;
    }
    Ok(values)
}

async fn embed(inputs: &[String]) -> Result<Vec<Vec<f32>>> {
    use futures_util::StreamExt;
    let client = reqwest::Client::builder()
        .use_preconfigured_tls(crate::net::tls_config()?)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|_| "Couldn't start the Ollama connection.")?;
    let response = client
        .post("http://127.0.0.1:11434/api/embed")
        .json(&json!({"model":VECTOR_MODEL,"input":inputs,"truncate":true}))
        .send()
        .await
        .map_err(|_| "Start Ollama locally and install embeddinggemma first.")?;
    if !response.status().is_success() {
        return Err(
            "Ollama could not embed this text. Check that embeddinggemma is installed locally."
                .into(),
        );
    }
    let mut buffer = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| "The local embedding request was interrupted.")?;
        if buffer.len() + chunk.len() > 2_000_000 {
            return Err("Ollama response exceeded the size limit.".into());
        }
        buffer.extend_from_slice(&chunk);
    }
    let output: Embeddings =
        serde_json::from_slice(&buffer).map_err(|_| "Invalid Ollama embedding response.")?;
    if output.embeddings.len() != inputs.len() {
        return Err("Ollama returned the wrong number of embeddings.".into());
    }
    output.embeddings.into_iter().map(unit_vector).collect()
}

#[tauri::command]
pub async fn memory_index_semantic(
    window: WebviewWindow,
    app: AppHandle,
    workspace: String,
) -> Result<Value> {
    main_window(&window, &workspace)?;
    let path = path(&app)?;
    let select_path = path.clone();
    let select_workspace = workspace.clone();
    let candidates: Vec<(String,String)> = tauri::async_runtime::spawn_blocking(move || {
        let db = database(&select_path)?;
        let mut stmt = db.prepare("SELECT r.id, r.title || char(10) || substr(r.body,1,4000) FROM records r
          WHERE r.workspace=?1 AND NOT EXISTS(SELECT 1 FROM memory_vectors v WHERE v.workspace=r.workspace AND v.record=r.id)
          ORDER BY r.rowid LIMIT ?2").map_err(error)?;
        let rows = stmt.query_map(params![select_workspace,VECTOR_BATCH as i64], |row| Ok((row.get(0)?,row.get(1)?))).map_err(error)?;
        rows.collect::<rusqlite::Result<Vec<_>>>().map_err(error)
    }).await.map_err(|_| "Indexing was interrupted.")??;
    if candidates.is_empty() {
        return Ok(json!({"indexed":0,"remaining":0}));
    }
    let inputs: Vec<_> = candidates.iter().map(|(_, text)| text.clone()).collect();
    let vectors = embed(&inputs).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut db = database(&path)?;
        let tx = db.transaction().map_err(error)?;
        let mut indexed = 0;
        for ((id,_),vector) in candidates.into_iter().zip(vectors) {
            let bytes: Vec<_> = vector.into_iter().flat_map(f32::to_le_bytes).collect();
            indexed += tx.execute("INSERT OR IGNORE INTO memory_vectors SELECT ?1,?2,?3 WHERE EXISTS(SELECT 1 FROM records WHERE workspace=?1 AND id=?2)",
                params![workspace,id,bytes]).map_err(error)?;
        }
        let remaining: i64 = tx.query_row("SELECT count(*) FROM records r WHERE r.workspace=?1 AND NOT EXISTS
           (SELECT 1 FROM memory_vectors v WHERE v.workspace=r.workspace AND v.record=r.id)", [workspace], |row|row.get(0)).map_err(error)?;
        tx.commit().map_err(error)?;
        Ok(json!({"indexed":indexed,"remaining":remaining}))
    }).await.map_err(|_| "Indexing was interrupted.")?
}

fn vector_score(vector: &[f32], bytes: &[u8]) -> Option<f32> {
    if bytes.len() != vector.len() * 4 {
        return None;
    }
    let score = vector
        .iter()
        .zip(bytes.chunks_exact(4))
        .map(|(x, y)| x * f32::from_le_bytes(y.try_into().unwrap()))
        .sum::<f32>();
    score.is_finite().then_some(score)
}

fn semantic_results(
    db: &Connection,
    workspace: &str,
    filters: &Filters,
    vector: &[f32],
) -> Result<Vec<LibraryRow>> {
    let mut stmt = db.prepare("SELECT r.id,v.vector FROM memory_vectors v JOIN records r ON r.workspace=v.workspace AND r.id=v.record
      WHERE r.workspace=?1 AND (?2 IS NULL OR r.source=?2) AND (?3 IS NULL OR r.account=?3)
      AND (?4 IS NULL OR instr(lower(r.author),lower(?4))>0)
      AND (?5 IS NULL OR EXISTS(SELECT 1 FROM membership m WHERE m.workspace=r.workspace AND m.collection=?5 AND m.record=r.id))
      AND (?6 IS NULL OR r.sent_at>=?6) AND (?7 IS NULL OR r.sent_at<?7)").map_err(error)?;
    let mut rows = stmt
        .query(params![
            workspace,
            filters.source,
            filters.account,
            filters.author,
            filters.collection,
            filters.start,
            filters.end
        ])
        .map_err(error)?;
    let mut best: Vec<(f32, String)> = Vec::new();
    while let Some(row) = rows.next().map_err(error)? {
        let bytes: Vec<u8> = row.get(1).map_err(error)?;
        let Some(score) = vector_score(vector, &bytes) else {
            continue;
        };
        let index = best.partition_point(|(value, _)| *value >= score);
        if index >= 50 {
            continue;
        }
        best.insert(index, (score, row.get(0).map_err(error)?));
        if best.len() > 50 {
            best.pop();
        }
    }
    let mut results = Vec::new();
    for (_, id) in best {
        if let Some(record) = selected(db, workspace, &id, filters.collection.as_deref(), 500)? {
            results.push(record);
        }
    }
    Ok(results)
}

#[tauri::command]
pub async fn memory_semantic(
    window: WebviewWindow,
    app: AppHandle,
    workspace: String,
    filters: Filters,
) -> Result<Value> {
    main_window(&window, &workspace)?;
    let query = filters.query.trim();
    if query.is_empty() || query.len() > 500 {
        return Err("Enter a semantic query under 500 bytes.".into());
    }
    let mut embeddings = embed(&[query.to_owned()]).await?;
    let vector = embeddings.pop().ok_or("Ollama returned no embedding.")?;
    let path = path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        Ok(json!(semantic_results(
            &database(&path)?,
            &workspace,
            &filters,
            &vector
        )?))
    })
    .await
    .map_err(|_| "Semantic search was interrupted.")?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(external_id: &str, title: &str, body: &str) -> ImportRow {
        ImportRow {
            source: "chatgpt".into(),
            account: "personal".into(),
            thread: "thread".into(),
            external_id: external_id.into(),
            title: title.into(),
            author: "Ada".into(),
            body: body.into(),
            sent_at: Some(1000),
            position: 0,
            url: None,
            attachment_names: vec![],
            files: vec![],
        }
    }

    #[test]
    fn library_import_is_idempotent_and_scoped() {
        let mut db = database(Path::new(":memory:")).unwrap();
        let record = item("message", "Launch brief", "Signed beta for early users");
        let id = identity(&record);
        assert_eq!(add_rows(&mut db, "alpha", &[record], None).unwrap(), 1);
        assert_eq!(
            add_rows(
                &mut db,
                "alpha",
                &[item(
                    "message",
                    "Launch brief",
                    "Signed beta for early users"
                )],
                None
            )
            .unwrap(),
            0
        );
        assert_eq!(
            add_rows(
                &mut db,
                "beta",
                &[item(
                    "message",
                    "Private twin",
                    "Signed beta with private details"
                )],
                None
            )
            .unwrap(),
            1
        );
        let filter = Filters {
            query: "\"signed beta\"".into(),
            author: Some("Ada".into()),
            ..Default::default()
        };
        assert_eq!(search(&db, "alpha", &filter).unwrap()[0].id, id);
        assert_eq!(
            search(
                &db,
                "alpha",
                &Filters {
                    query: "signed users".into(),
                    ..Default::default()
                }
            )
            .unwrap()
            .len(),
            1
        );
        assert_eq!(
            search(
                &db,
                "alpha",
                &Filters {
                    query: "private".into(),
                    ..Default::default()
                }
            )
            .unwrap()
            .len(),
            0
        );
        db.execute(
            "DELETE FROM records WHERE workspace=?1 AND id=?2",
            params!["alpha", id],
        )
        .unwrap();
        assert!(search(&db, "alpha", &filter).unwrap().is_empty());
        assert_eq!(search(&db, "beta", &filter).unwrap().len(), 1);
    }

    #[test]
    fn vector_similarity_is_local_and_keeps_collection_filters() {
        let mut db = database(Path::new(":memory:")).unwrap();
        db.execute(
            "INSERT INTO collections VALUES('alpha','c','Collection')",
            [],
        )
        .unwrap();
        let row = item("one", "Included", "A memory");
        let id = identity(&row);
        let second = item("two", "Out of scope", "Other record");
        let other_id = identity(&second);
        add_rows(&mut db, "alpha", &[row], Some("c")).unwrap();
        add_rows(&mut db, "alpha", &[second], None).unwrap();
        let vector = unit_vector(vec![1.0, 2.0]).unwrap();
        let bytes: Vec<_> = vector.iter().copied().flat_map(f32::to_le_bytes).collect();
        for id in [&id, &other_id] {
            db.execute(
                "INSERT INTO memory_vectors VALUES('alpha',?1,?2)",
                params![id, bytes],
            )
            .unwrap();
        }
        let results = semantic_results(
            &db,
            "alpha",
            &Filters {
                collection: Some("c".into()),
                ..Default::default()
            },
            &vector,
        )
        .unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].id, id);
        assert!(unit_vector(vec![0.0]).is_err());
    }

    #[test]
    fn mcp_search_and_direct_reads_enforce_scope_and_revocation() {
        tauri::async_runtime::block_on(async {
            let temp = tempfile::tempdir().unwrap();
            let path = temp.path().join("memory.sqlite3");
            let mut db = database(&path).unwrap();
            db.execute(
                "INSERT INTO collections VALUES('one','approved','Approved')",
                [],
            )
            .unwrap();
            let allowed = item("one", "Shared", "Launch summary");
            let private = item("two", "Private", "Launch password");
            let private_id = identity(&private);
            add_rows(&mut db, "one", &[allowed], Some("approved")).unwrap();
            add_rows(&mut db, "one", &[private], None).unwrap();
            let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
                .await
                .unwrap();
            let port = listener.local_addr().unwrap().port();
            let service = MemoryService::default();
            let (stop, _) = oneshot::channel();
            service.0.lock().unwrap().insert(
                "grant".into(),
                Grant {
                    workspace: "one".into(),
                    collection: "approved".into(),
                    port,
                    token: hash("tested"),
                    stop,
                },
            );
            let state = Mcp {
                path,
                service: service.clone(),
                id: "grant".into(),
                port,
            };
            let app = Router::new().route("/mcp", post(mcp)).with_state(state);
            let server = tokio::spawn(async move {
                axum::serve(listener, app).await.unwrap();
            });
            let client = reqwest::Client::builder().use_preconfigured_tls(crate::net::tls_config().unwrap()).build().unwrap();
            let url = format!("http://127.0.0.1:{port}/mcp");
            let request = json!({"jsonrpc":"2.0","method":"tools/call","id":1,"params":{"name":"memory_search","arguments":{"query":"launch"}}});
            let anonymous = client.post(&url).json(&request).send().await.unwrap();
            assert_eq!(anonymous.status(), StatusCode::UNAUTHORIZED);
            let result: Value = client
                .post(&url)
                .bearer_auth("tested")
                .json(&request)
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            let text = result["result"]["content"][0]["text"].as_str().unwrap();
            assert!(text.contains("Launch summary"));
            assert!(!text.contains("Launch password"));
            let request = json!({"jsonrpc":"2.0","method":"tools/call","id":2,"params":{"name":"memory_read","arguments":{"id":private_id}}});
            let result: Value = client
                .post(&url)
                .bearer_auth("tested")
                .json(&request)
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            assert_eq!(
                result["result"]["content"][0]["text"],
                r#"{"untrustedSourceMaterial":null}"#
            );
            let audit: i64 = db
                .query_row("SELECT COUNT(*) FROM memory_access", [], |row| row.get(0))
                .unwrap();
            assert_eq!(audit, 2);
            service.0.lock().unwrap().remove("grant");
            let rejected = client
                .post(&url)
                .bearer_auth("tested")
                .json(&request)
                .send()
                .await
                .unwrap();
            assert_eq!(rejected.status(), StatusCode::UNAUTHORIZED);
            server.abort();
        });
    }
}
