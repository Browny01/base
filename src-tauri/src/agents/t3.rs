//! Read-only view of the local T3 Code state database.
//!
//! T3 keeps its state in `~/.t3/userdata/statev2.sqlite` (or `$T3CODE_HOME`).
//! We open it with `SQLITE_OPEN_READ_ONLY` and `PRAGMA query_only`, never write
//! to it, and check the tables and columns we read before querying, so a T3
//! update that changes the schema shows "unsupported" instead of breaking the
//! board. Verified against T3 Code v0.1.15.

use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

const RECENT_THREADS: i64 = 35;
const ACTIVE: &[&str] = &["queued", "preparing", "starting", "running", "waiting"];

/// Tables and the columns this reader relies on.
const REQUIRED: &[(&str, &[&str])] = &[
    ("projection_projects", &["project_id", "title", "deleted_at"]),
    ("orchestration_v2_projection_threads", &["thread_id", "project_id", "title", "default_provider", "updated_at", "archived_at", "deleted_at", "payload_json"]),
    ("orchestration_v2_projection_runs", &["thread_id", "status", "ordinal"]),
    ("orchestration_v2_projection_runtime_requests", &["runtime_request_id", "thread_id", "kind", "status", "created_at", "payload_json"]),
    ("orchestration_v2_projection_messages", &["thread_id", "role", "created_at", "payload_json"]),
];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct T3PullRequest {
    pub number: i64,
    pub repository: String,
    pub url: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct T3Request {
    pub id: String,
    pub thread_id: String,
    pub kind: String,
    pub summary: String,
    pub created_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct T3Thread {
    pub id: String,
    pub machine: String,
    pub repo: String,
    pub title: String,
    pub provider: String,
    pub branch: Option<String>,
    /// queued · preparing · starting · running · waiting · completed · failed · cancelled · interrupted · idle
    pub run_status: String,
    pub latest_message: Option<String>,
    pub updated_at: String,
    pub pull_requests: Vec<T3PullRequest>,
    pub pending_requests: Vec<T3Request>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowQuestion {
    pub run_id: String,
    pub wait_name: String,
    pub workflow_name: String,
    pub prompt: String,
    pub choices: Vec<String>,
    pub created_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum T3Status {
    NotInstalled,
    Ok,
    UnsupportedSchema { missing: Vec<String> },
    Error { message: String },
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct T3Snapshot {
    pub status: T3Status,
    pub threads: Vec<T3Thread>,
    pub workflow_questions: Vec<WorkflowQuestion>,
}

impl T3Snapshot {
    pub fn empty(status: T3Status) -> Self {
        Self { status, threads: Vec::new(), workflow_questions: Vec::new() }
    }
}

/// `$T3CODE_HOME`, else `~/.t3`.
pub fn default_home() -> Option<PathBuf> {
    if let Some(h) = std::env::var_os("T3CODE_HOME").filter(|h| !h.is_empty()) {
        return Some(PathBuf::from(h));
    }
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?;
    Some(PathBuf::from(home).join(".t3"))
}

/// Whether T3 has workflows turned on (only then are workflow questions listed).
pub fn workflows_enabled(home: &Path) -> bool {
    std::fs::read_to_string(home.join("userdata").join("settings.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get("workflowsEnabled").and_then(serde_json::Value::as_bool))
        .unwrap_or(false)
}

/// One line of at most `max` characters, whitespace collapsed.
pub fn snippet(text: &str, max: usize) -> String {
    let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.chars().count() <= max {
        return flat;
    }
    let cut: String = flat.chars().take(max.saturating_sub(1)).collect();
    format!("{}…", cut.trim_end())
}

fn summarize_request(kind: &str, payload: &str) -> String {
    let v: serde_json::Value = serde_json::from_str(payload).unwrap_or_default();
    ["question", "prompt", "message", "command", "reason", "title", "summary"]
        .iter()
        .find_map(|k| v.get(k).and_then(serde_json::Value::as_str).map(str::trim).filter(|s| !s.is_empty()))
        .map(|s| snippet(s, 200))
        .unwrap_or_else(|| match kind {
            "user_input" => "Waiting for your answer in T3".to_string(),
            "approval" | "command_approval" | "file_approval" => "Waiting for your approval in T3".to_string(),
            other => format!("Waiting for you in T3 ({})", snippet(other, 40)),
        })
}

fn status_rank(s: &str) -> u8 {
    match s {
        "waiting" => 5,
        "running" => 4,
        "starting" => 3,
        "preparing" => 2,
        _ => 1,
    }
}

pub struct T3Reader {
    home: PathBuf,
    conn: Option<Connection>,
}

struct ThreadRow {
    id: String,
    project_id: String,
    title: String,
    provider: String,
    updated_at: String,
    branch: Option<String>,
}

impl T3Reader {
    pub fn new(home: PathBuf) -> Self {
        Self { home, conn: None }
    }

    pub fn db_path(&self) -> PathBuf {
        self.home.join("userdata").join("statev2.sqlite")
    }

    /// Modification times of the database and its WAL, to skip reads when nothing changed.
    pub fn stamp(&self) -> Option<(SystemTime, Option<SystemTime>)> {
        let db = self.db_path();
        let main = std::fs::metadata(&db).and_then(|m| m.modified()).ok()?;
        let wal = std::fs::metadata(db.with_extension("sqlite-wal")).and_then(|m| m.modified()).ok();
        Some((main, wal))
    }

    fn connection(&mut self) -> Result<&Connection, String> {
        if self.conn.is_none() {
            let conn = Connection::open_with_flags(self.db_path(), OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)
                .map_err(|e| e.to_string())?;
            conn.execute_batch("PRAGMA query_only = ON; PRAGMA busy_timeout = 1000;").map_err(|e| e.to_string())?;
            self.conn = Some(conn);
        }
        Ok(self.conn.as_ref().expect("connection just opened"))
    }

    pub fn read(&mut self, machine: &str) -> T3Snapshot {
        if !self.db_path().exists() {
            self.conn = None;
            return T3Snapshot::empty(T3Status::NotInstalled);
        }
        let result = self.connection().and_then(|c| {
            let missing = missing_schema(c)?;
            if !missing.is_empty() {
                return Ok(T3Snapshot::empty(T3Status::UnsupportedSchema { missing }));
            }
            read_threads(c, machine).map(|threads| T3Snapshot { status: T3Status::Ok, threads, workflow_questions: Vec::new() })
        });
        result.unwrap_or_else(|message| {
            // Reopen next time: T3 may have restarted or compacted the file.
            self.conn = None;
            T3Snapshot::empty(T3Status::Error { message })
        })
    }
}

fn columns(c: &Connection, table: &str) -> Result<HashSet<String>, String> {
    let mut stmt = c.prepare("SELECT name FROM pragma_table_info(?1)").map_err(|e| e.to_string())?;
    let rows = stmt.query_map([table], |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

fn missing_schema(c: &Connection) -> Result<Vec<String>, String> {
    let mut missing = Vec::new();
    for (table, cols) in REQUIRED {
        let have = columns(c, table)?;
        if have.is_empty() {
            missing.push((*table).to_string());
            continue;
        }
        missing.extend(cols.iter().filter(|col| !have.contains(**col)).map(|col| format!("{table}.{col}")));
    }
    Ok(missing)
}

fn e(err: rusqlite::Error) -> String {
    err.to_string()
}

fn read_threads(c: &Connection, machine: &str) -> Result<Vec<T3Thread>, String> {
    let projects: HashMap<String, String> = c
        .prepare("SELECT project_id, title FROM projection_projects WHERE deleted_at IS NULL")
        .map_err(e)?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(e)?
        .collect::<Result<_, _>>()
        .map_err(e)?;

    let mut active: HashMap<String, String> = HashMap::new();
    let placeholders = ACTIVE.iter().map(|_| "?").collect::<Vec<_>>().join(",");
    let mut stmt = c.prepare(&format!("SELECT thread_id, status FROM orchestration_v2_projection_runs WHERE status IN ({placeholders})")).map_err(e)?;
    for row in stmt.query_map(rusqlite::params_from_iter(ACTIVE), |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).map_err(e)? {
        let (thread, status) = row.map_err(e)?;
        if active.get(&thread).is_none_or(|cur| status_rank(&status) > status_rank(cur)) {
            active.insert(thread, status);
        }
    }

    let mut pending: HashMap<String, Vec<T3Request>> = HashMap::new();
    let mut stmt = c
        .prepare("SELECT runtime_request_id, thread_id, kind, created_at, payload_json FROM orchestration_v2_projection_runtime_requests WHERE status = 'pending'")
        .map_err(e)?;
    for row in stmt
        .query_map([], |r| {
            let kind: String = r.get(2)?;
            let payload: Option<String> = r.get(4)?;
            Ok(T3Request { id: r.get(0)?, thread_id: r.get(1)?, summary: summarize_request(&kind, payload.as_deref().unwrap_or("")), kind, created_at: r.get(3)? })
        })
        .map_err(e)?
    {
        let req = row.map_err(e)?;
        pending.entry(req.thread_id.clone()).or_default().push(req);
    }

    const SELECT: &str = "SELECT thread_id, project_id, title, default_provider, updated_at, json_extract(payload_json, '$.branch')
                          FROM orchestration_v2_projection_threads";
    let map_row = |r: &rusqlite::Row| -> rusqlite::Result<ThreadRow> {
        Ok(ThreadRow { id: r.get(0)?, project_id: r.get(1)?, title: r.get(2)?, provider: r.get(3)?, updated_at: r.get(4)?, branch: r.get(5)? })
    };
    // Settled threads and subagents are left out before the limit, so they can't push recent work off the list.
    let mut rows: Vec<ThreadRow> = c
        .prepare(&format!(
            "{SELECT} WHERE deleted_at IS NULL AND archived_at IS NULL
               AND coalesce(json_extract(payload_json, '$.lineage.relationshipToParent'), '') <> 'subagent'
               AND coalesce(json_extract(payload_json, '$.settledOverride'), '') <> 'settled'
             ORDER BY updated_at DESC LIMIT {RECENT_THREADS}"
        ))
        .map_err(e)?
        .query_map([], map_row)
        .map_err(e)?
        .collect::<Result<_, _>>()
        .map_err(e)?;
    let seen: HashSet<String> = rows.iter().map(|r| r.id.clone()).collect();
    let mut by_id = c.prepare(&format!("{SELECT} WHERE thread_id = ?1 AND deleted_at IS NULL")).map_err(e)?;
    for id in active.keys().chain(pending.keys()).collect::<HashSet<_>>() {
        if !seen.contains(id) {
            if let Some(row) = by_id.query_row([id], map_row).optional().map_err(e)? {
                rows.push(row);
            }
        }
    }

    let prs = read_pull_requests(c, &rows)?;
    let mut last_run = c.prepare("SELECT status FROM orchestration_v2_projection_runs WHERE thread_id = ?1 ORDER BY ordinal DESC LIMIT 1").map_err(e)?;
    let mut last_msg = c
        .prepare(
            "SELECT json_extract(payload_json, '$.text') FROM orchestration_v2_projection_messages
             WHERE thread_id = ?1 AND role = 'assistant' ORDER BY created_at DESC LIMIT 1",
        )
        .map_err(e)?;
    let mut threads = Vec::with_capacity(rows.len());
    for row in rows {
        let run_status = match active.get(&row.id) {
            Some(s) => s.clone(),
            None => last_run.query_row([&row.id], |r| r.get::<_, String>(0)).optional().map_err(e)?.unwrap_or_else(|| "idle".into()),
        };
        let latest: Option<String> = last_msg.query_row([&row.id], |r| r.get::<_, Option<String>>(0)).optional().map_err(e)?.flatten();
        threads.push(T3Thread {
            machine: machine.to_string(),
            repo: projects.get(&row.project_id).cloned().unwrap_or_else(|| "unknown".into()),
            title: if row.title.trim().is_empty() { "(untitled thread)".into() } else { snippet(&row.title, 160) },
            provider: if row.provider.is_empty() { "t3".into() } else { row.provider },
            branch: row.branch.filter(|b| !b.is_empty()),
            run_status,
            latest_message: latest.map(|m| snippet(&m, 220)).filter(|m| !m.is_empty()),
            updated_at: row.updated_at,
            pull_requests: prs.get(&row.id).cloned().unwrap_or_default(),
            pending_requests: pending.remove(&row.id).unwrap_or_default(),
            id: row.id,
        });
    }
    Ok(threads)
}

/// Linked pull requests; older T3 versions have no such table.
fn read_pull_requests(c: &Connection, rows: &[ThreadRow]) -> Result<HashMap<String, Vec<T3PullRequest>>, String> {
    let mut out: HashMap<String, Vec<T3PullRequest>> = HashMap::new();
    let have = columns(c, "projection_thread_pull_requests")?;
    if !["thread_id", "repository", "number", "url"].iter().all(|col| have.contains(*col)) {
        return Ok(out);
    }
    let mut stmt = c.prepare("SELECT repository, number, url FROM projection_thread_pull_requests WHERE thread_id = ?1").map_err(e)?;
    for row in rows {
        let prs = stmt
            .query_map([&row.id], |r| Ok(T3PullRequest { repository: r.get(0)?, number: r.get(1)?, url: r.get(2)? }))
            .map_err(e)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(e)?;
        if !prs.is_empty() {
            out.insert(row.id.clone(), prs);
        }
    }
    Ok(out)
}

#[cfg(test)]
pub mod fixture {
    //! A tiny T3-shaped database with made-up rows, for tests.
    use rusqlite::{params, Connection};
    use std::path::Path;

    pub const SCHEMA: &str = "
        CREATE TABLE projection_projects (project_id TEXT, title TEXT, workspace_root TEXT, deleted_at TEXT, archived_at TEXT);
        CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, project_id TEXT, title TEXT, default_provider TEXT,
            created_at TEXT, updated_at TEXT, archived_at TEXT, deleted_at TEXT, payload_json TEXT);
        CREATE TABLE orchestration_v2_projection_runs (run_id TEXT, thread_id TEXT, ordinal INTEGER, status TEXT, requested_at TEXT);
        CREATE TABLE orchestration_v2_projection_runtime_requests (runtime_request_id TEXT, thread_id TEXT, kind TEXT, status TEXT,
            created_at TEXT, resolved_at TEXT, payload_json TEXT);
        CREATE TABLE orchestration_v2_projection_messages (message_id TEXT, thread_id TEXT, role TEXT, created_at TEXT, payload_json TEXT);
        CREATE TABLE projection_thread_pull_requests (thread_id TEXT, repository TEXT, number INTEGER, url TEXT);";

    pub fn create(home: &Path) {
        let dir = home.join("userdata");
        std::fs::create_dir_all(&dir).unwrap();
        let c = Connection::open(dir.join("statev2.sqlite")).unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c.execute("INSERT INTO projection_projects VALUES ('p1', 'base', '/src/base', NULL, NULL)", []).unwrap();
        let thread = |id: &str, title: &str, updated: &str, payload: &str| {
            c.execute(
                "INSERT INTO orchestration_v2_projection_threads VALUES (?1, 'p1', ?2, 'codex', ?3, ?3, NULL, NULL, ?4)",
                params![id, title, updated, payload],
            )
            .unwrap();
        };
        thread("11111111-0000-0000-0000-000000000001", "Add agent board", "2026-12-08T10:00:00Z", r#"{"branch":"feature/agents"}"#);
        thread("11111111-0000-0000-0000-000000000002", "Fix flaky test", "2026-12-08T09:00:00Z", "{}");
        thread("11111111-0000-0000-0000-000000000003", "Settled work", "2026-12-08T11:00:00Z", r#"{"settledOverride":"settled"}"#);
        thread("11111111-0000-0000-0000-000000000004", "Subagent", "2026-12-08T11:00:00Z", r#"{"lineage":{"relationshipToParent":"subagent"}}"#);
        let run = |thread: &str, ordinal: i64, status: &str| {
            c.execute("INSERT INTO orchestration_v2_projection_runs VALUES ('r', ?1, ?2, ?3, '')", params![thread, ordinal, status]).unwrap();
        };
        run("11111111-0000-0000-0000-000000000001", 1, "completed");
        run("11111111-0000-0000-0000-000000000001", 2, "running");
        run("11111111-0000-0000-0000-000000000002", 1, "failed");
        c.execute(
            "INSERT INTO orchestration_v2_projection_runtime_requests VALUES ('req-1', '11111111-0000-0000-0000-000000000001', 'user_input', 'pending', '2026-12-08T10:01:00Z', NULL, '{}')",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO orchestration_v2_projection_messages VALUES ('m1', '11111111-0000-0000-0000-000000000002', 'assistant', '2026-12-08T09:00:00Z', '{\"text\":\"Tests  failed\\n on CI\"}')",
            [],
        )
        .unwrap();
        c.execute("INSERT INTO projection_thread_pull_requests VALUES ('11111111-0000-0000-0000-000000000001', 'Browny01/base', 15, 'https://github.com/Browny01/base/pull/15')", [])
            .unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_not_installed() {
        let dir = tempfile::tempdir().unwrap();
        let mut r = T3Reader::new(dir.path().to_path_buf());
        assert_eq!(r.read("box").status, T3Status::NotInstalled);
        assert!(r.stamp().is_none());
    }

    #[test]
    fn reads_threads_requests_and_pull_requests() {
        let dir = tempfile::tempdir().unwrap();
        fixture::create(dir.path());
        let mut r = T3Reader::new(dir.path().to_path_buf());
        let snap = r.read("box");
        assert_eq!(snap.status, T3Status::Ok);
        let titles: Vec<_> = snap.threads.iter().map(|t| t.title.as_str()).collect();
        assert_eq!(titles, vec!["Add agent board", "Fix flaky test"], "settled threads and subagents are left out");
        let a = &snap.threads[0];
        assert_eq!((a.run_status.as_str(), a.repo.as_str(), a.branch.as_deref(), a.machine.as_str()), ("running", "base", Some("feature/agents"), "box"));
        assert_eq!(a.pending_requests.len(), 1);
        assert_eq!(a.pending_requests[0].summary, "Waiting for your answer in T3");
        assert_eq!(a.pull_requests[0].number, 15);
        let b = &snap.threads[1];
        assert_eq!(b.run_status, "failed");
        assert_eq!(b.latest_message.as_deref(), Some("Tests failed on CI"));
        assert!(r.stamp().is_some());
    }

    #[test]
    fn never_writes_to_the_t3_database() {
        let dir = tempfile::tempdir().unwrap();
        fixture::create(dir.path());
        let mut r = T3Reader::new(dir.path().to_path_buf());
        r.read("box");
        let c = r.connection().unwrap();
        assert!(c.execute("DELETE FROM projection_projects", []).is_err(), "connection is read-only");
    }

    #[test]
    fn degrades_when_the_schema_differs() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("userdata");
        std::fs::create_dir_all(&path).unwrap();
        Connection::open(path.join("statev2.sqlite")).unwrap().execute_batch("CREATE TABLE projection_projects (project_id TEXT);").unwrap();
        let snap = T3Reader::new(dir.path().to_path_buf()).read("box");
        match snap.status {
            T3Status::UnsupportedSchema { missing } => {
                assert!(missing.contains(&"projection_projects.title".to_string()));
                assert!(missing.contains(&"orchestration_v2_projection_threads".to_string()));
            }
            other => panic!("expected unsupported schema, got {other:?}"),
        }
        assert!(snap.threads.is_empty());
    }

    #[test]
    fn snippets_and_summaries() {
        assert_eq!(snippet("a\n\n b", 10), "a b");
        assert_eq!(snippet("abcdefghijkl", 5), "abcd…");
        assert_eq!(summarize_request("approval", "{}"), "Waiting for your approval in T3");
        assert_eq!(summarize_request("user_input", r#"{"question":"Ship it?"}"#), "Ship it?");
    }
}
