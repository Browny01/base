//! SQLite storage for the agent board (`<app data>/agents/agents.sqlite3`).
//!
//! Separate from the workspace database: agents write here through the API
//! while the window may be closed, and the board is per machine, not per
//! workspace (docs/DECISIONS.md D-059). All values are bound parameters.

use super::model::{AttachmentRef, Post, Reply, Source, ValidPost, WorkState};
use super::secrets::new_id;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::Serialize;
use std::path::Path;

const MIGRATIONS: &[&str] = &[
    // v1
    "CREATE TABLE posts (
        id TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        agent TEXT NOT NULL,
        source TEXT NOT NULL,
        machine TEXT NOT NULL,
        repo TEXT,
        branch TEXT,
        topic TEXT,
        to_agent TEXT,
        state TEXT NOT NULL,
        message TEXT NOT NULL,
        details TEXT,
        thread_id TEXT,
        choices TEXT NOT NULL DEFAULT '[]',
        multi_select INTEGER NOT NULL DEFAULT 0,
        recommended TEXT,
        attachments TEXT NOT NULL DEFAULT '[]',
        touches TEXT NOT NULL DEFAULT '[]',
        callback_url TEXT,
        resolved_at INTEGER,
        resolved_by TEXT
     );
     CREATE INDEX posts_open ON posts(resolved_at, state);
     CREATE INDEX posts_created ON posts(created_at);
     CREATE TABLE replies (
        id TEXT PRIMARY KEY,
        post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        author TEXT NOT NULL,
        source TEXT NOT NULL,
        message TEXT NOT NULL
     );
     CREATE INDEX replies_post ON replies(post_id, created_at);
     CREATE TABLE attachments (
        id TEXT PRIMARY KEY,
        mime TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        data BLOB NOT NULL
     );
     CREATE TABLE events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at INTEGER NOT NULL,
        agent TEXT NOT NULL COLLATE NOCASE,
        kind TEXT NOT NULL,
        post_id TEXT NOT NULL,
        text TEXT NOT NULL
     );
     CREATE INDEX events_agent ON events(agent, seq);
     CREATE TABLE inbox_cursors (agent TEXT PRIMARY KEY COLLATE NOCASE, seq INTEGER NOT NULL);
     CREATE TABLE machines (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        added_at INTEGER NOT NULL
     );
     CREATE TABLE dismissed (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
     CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
];

const DAY: i64 = 86_400_000;
/// The author name the board uses for the person at the keyboard.
pub const YOU: &str = "you";

/// Something an agent should hear about: a reply, a handoff or a finished task.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AgentEvent {
    pub seq: i64,
    pub created_at: i64,
    pub agent: String,
    pub kind: String,
    pub post_id: String,
    pub text: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Machine {
    pub id: String,
    pub name: String,
    pub url: String,
    pub added_at: i64,
}

pub struct Store {
    conn: Connection,
}

const POST_COLS: &str = "id, created_at, updated_at, agent, source, machine, repo, branch, topic, to_agent, state, message, details,
    thread_id, choices, multi_select, recommended, attachments, touches, callback_url IS NOT NULL, resolved_at, resolved_by";

fn json_list<T: serde::de::DeserializeOwned>(s: String) -> Vec<T> {
    serde_json::from_str(&s).unwrap_or_default()
}

fn post_from_row(r: &Row) -> rusqlite::Result<Post> {
    let state: String = r.get(10)?;
    let atts: Vec<(String, String, usize)> = json_list(r.get(17)?);
    Ok(Post {
        id: r.get(0)?,
        created_at: r.get(1)?,
        updated_at: r.get(2)?,
        agent: r.get(3)?,
        source: Source::parse(&r.get::<_, String>(4)?),
        machine: r.get(5)?,
        repo: r.get(6)?,
        branch: r.get(7)?,
        topic: r.get(8)?,
        to: r.get(9)?,
        state: WorkState::parse(&state).unwrap_or(WorkState::Note),
        message: r.get(11)?,
        details: r.get(12)?,
        thread_id: r.get(13)?,
        choices: json_list(r.get(14)?),
        multi_select: r.get::<_, i64>(15)? != 0,
        recommended: r.get(16)?,
        attachments: atts.into_iter().map(|(id, mime, bytes)| AttachmentRef { id, mime, bytes }).collect(),
        touches: json_list(r.get(18)?),
        has_callback: r.get(19)?,
        resolved_at: r.get(20)?,
        resolved_by: r.get(21)?,
        replies: Vec::new(),
    })
}

fn sha256_hex(bytes: &[u8]) -> String {
    aws_lc_rs::digest::digest(&aws_lc_rs::digest::SHA256, bytes).as_ref().iter().map(|b| format!("{b:02x}")).collect()
}

impl Store {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let store = Self::init(Connection::open(path)?)?;
        let _ = super::secrets::restrict(path, 0o600);
        Ok(store)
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

    pub fn create_post(&mut self, p: &ValidPost, source: Source, machine: &str, now: i64) -> rusqlite::Result<Post> {
        let id = new_id("post", now);
        let tx = self.conn.transaction()?;
        let mut atts = Vec::new();
        for img in &p.images {
            let aid = sha256_hex(&img.bytes);
            tx.execute(
                "INSERT OR IGNORE INTO attachments (id, mime, created_at, data) VALUES (?1, ?2, ?3, ?4)",
                params![aid, img.mime, now, img.bytes],
            )?;
            atts.push((aid, img.mime, img.bytes.len()));
        }
        // A new post from the same agent on the same work replaces its earlier status line.
        tx.execute(
            "UPDATE posts SET resolved_at = ?1, resolved_by = ?2, updated_at = ?1
             WHERE resolved_at IS NULL AND state = 'working' AND agent = ?3 COLLATE NOCASE
               AND repo IS ?4 AND branch IS ?5",
            params![now, format!("replaced by {id}"), p.agent, p.repo, p.branch],
        )?;
        let resolved = p.state.is_final().then_some(now);
        tx.execute(
            "INSERT INTO posts (id, created_at, updated_at, agent, source, machine, repo, branch, topic, to_agent, state, message, details,
             thread_id, choices, multi_select, recommended, attachments, touches, callback_url, resolved_at, resolved_by)
             VALUES (?1, ?2, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)",
            params![
                id,
                now,
                p.agent,
                source.as_str(),
                machine,
                p.repo,
                p.branch,
                p.topic,
                p.to,
                p.state.as_str(),
                p.message,
                p.details,
                p.thread_id,
                serde_json::to_string(&p.choices).unwrap_or_default(),
                p.multi_select as i64,
                p.recommended,
                serde_json::to_string(&atts).unwrap_or_default(),
                serde_json::to_string(&p.touches).unwrap_or_default(),
                p.callback_url,
                resolved,
                resolved.map(|_| p.agent.clone()),
            ],
        )?;
        if let Some(to) = &p.to {
            push_event(&tx, now, to, "handoff", &id, &p.message)?;
        }
        tx.commit()?;
        Ok(self.get_post(&id)?.expect("post just inserted"))
    }

    /// Adds a reply; `resolve` also closes the post. The post's agent hears about replies from anyone else.
    pub fn reply(&mut self, post_id: &str, author: &str, source: Source, message: &str, resolve: bool, now: i64) -> Result<(Post, Reply), String> {
        let post = self.get_post(post_id).map_err(|e| e.to_string())?.ok_or("post not found")?;
        let reply = Reply {
            id: new_id("rep", now),
            post_id: post_id.to_string(),
            created_at: now,
            author: author.to_string(),
            source,
            message: message.to_string(),
        };
        let tx = self.conn.transaction().map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO replies (id, post_id, created_at, author, source, message) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![reply.id, post_id, now, author, source.as_str(), message],
        )
        .map_err(|e| e.to_string())?;
        if resolve && post.resolved_at.is_none() {
            tx.execute("UPDATE posts SET resolved_at = ?1, resolved_by = ?2, updated_at = ?1 WHERE id = ?3", params![now, author, post_id])
                .map_err(|e| e.to_string())?;
        } else {
            tx.execute("UPDATE posts SET updated_at = ?1 WHERE id = ?2", params![now, post_id]).map_err(|e| e.to_string())?;
        }
        if !author.eq_ignore_ascii_case(&post.agent) && !post.agent.eq_ignore_ascii_case(YOU) {
            push_event(&tx, now, &post.agent, "reply", post_id, message).map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        let post = self.get_post(post_id).map_err(|e| e.to_string())?.ok_or("post not found")?;
        Ok((post, reply))
    }

    /// Closes a post. Checking off a task an agent left tells that agent.
    pub fn resolve(&mut self, post_id: &str, by: &str, now: i64) -> Result<Post, String> {
        let post = self.get_post(post_id).map_err(|e| e.to_string())?.ok_or("post not found")?;
        if post.resolved_at.is_some() {
            return Ok(post);
        }
        let tx = self.conn.transaction().map_err(|e| e.to_string())?;
        tx.execute("UPDATE posts SET resolved_at = ?1, resolved_by = ?2, updated_at = ?1 WHERE id = ?3", params![now, by, post_id])
            .map_err(|e| e.to_string())?;
        if post.state == WorkState::Todo && !post.agent.eq_ignore_ascii_case(YOU) && !by.eq_ignore_ascii_case(&post.agent) {
            push_event(&tx, now, &post.agent, "todo_done", post_id, &post.message).map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        self.get_post(post_id).map_err(|e| e.to_string())?.ok_or_else(|| "post not found".into())
    }

    /// Reopens a resolved post (undo of done/dismiss).
    pub fn reopen(&mut self, post_id: &str, now: i64) -> Result<(), String> {
        let n = self
            .conn
            .execute("UPDATE posts SET resolved_at = NULL, resolved_by = NULL, updated_at = ?1 WHERE id = ?2", params![now, post_id])
            .map_err(|e| e.to_string())?;
        if n == 0 { Err("post not found".into()) } else { Ok(()) }
    }

    /// "Later": moves an open question to the quiet task list.
    pub fn defer(&mut self, post_id: &str, now: i64) -> Result<(), String> {
        let n = self
            .conn
            .execute(
                "UPDATE posts SET state = 'todo', updated_at = ?1 WHERE id = ?2 AND resolved_at IS NULL AND state IN ('needs-you', 'blocked')",
                params![now, post_id],
            )
            .map_err(|e| e.to_string())?;
        if n == 0 { Err("only open questions can be deferred".into()) } else { Ok(()) }
    }

    pub fn get_post(&self, id: &str) -> rusqlite::Result<Option<Post>> {
        let mut stmt = self.conn.prepare_cached(&format!("SELECT {POST_COLS} FROM posts WHERE id = ?1"))?;
        let post = stmt.query_row([id], post_from_row).optional()?;
        post.map(|p| self.with_replies(p)).transpose()
    }

    pub fn callback_url(&self, post_id: &str) -> rusqlite::Result<Option<String>> {
        self.conn
            .query_row("SELECT callback_url FROM posts WHERE id = ?1", [post_id], |r| r.get::<_, Option<String>>(0))
            .optional()
            .map(Option::flatten)
    }

    fn with_replies(&self, mut p: Post) -> rusqlite::Result<Post> {
        let mut stmt = self
            .conn
            .prepare_cached("SELECT id, post_id, created_at, author, source, message FROM replies WHERE post_id = ?1 ORDER BY created_at, id")?;
        p.replies = stmt
            .query_map([&p.id], |r| {
                Ok(Reply {
                    id: r.get(0)?,
                    post_id: r.get(1)?,
                    created_at: r.get(2)?,
                    author: r.get(3)?,
                    source: Source::parse(&r.get::<_, String>(4)?),
                    message: r.get(5)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        Ok(p)
    }

    fn query_posts(&self, sql_where: &str, args: &[&dyn rusqlite::ToSql]) -> rusqlite::Result<Vec<Post>> {
        let mut stmt = self.conn.prepare_cached(&format!("SELECT {POST_COLS} FROM posts WHERE {sql_where}"))?;
        let rows = stmt.query_map(args, post_from_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
        rows.into_iter().map(|p| self.with_replies(p)).collect()
    }

    /// Unresolved posts, newest first.
    pub fn open_posts(&self) -> rusqlite::Result<Vec<Post>> {
        self.query_posts("resolved_at IS NULL ORDER BY created_at DESC LIMIT 500", &[])
    }

    /// Finished work, notes and answered questions since `since`, newest first.
    pub fn updates(&self, since: i64, limit: i64) -> rusqlite::Result<Vec<Post>> {
        self.query_posts(
            "resolved_at IS NOT NULL AND resolved_at >= ?1 AND (resolved_by IS NULL OR resolved_by NOT LIKE 'replaced by %')
             ORDER BY resolved_at DESC LIMIT ?2",
            &[&since, &limit],
        )
    }

    pub fn attachment(&self, id: &str) -> rusqlite::Result<Option<(String, Vec<u8>)>> {
        self.conn
            .query_row("SELECT mime, data FROM attachments WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()
    }

    /// Events for one agent (or all) after `after`, oldest first.
    pub fn events_after(&self, agent: Option<&str>, after: i64, limit: i64) -> rusqlite::Result<Vec<AgentEvent>> {
        let mut stmt = self.conn.prepare_cached(
            "SELECT seq, created_at, agent, kind, post_id, text FROM events
             WHERE seq > ?1 AND (?2 IS NULL OR agent = ?2) ORDER BY seq LIMIT ?3",
        )?;
        let rows = stmt.query_map(params![after, agent, limit], |r| {
            Ok(AgentEvent { seq: r.get(0)?, created_at: r.get(1)?, agent: r.get(2)?, kind: r.get(3)?, post_id: r.get(4)?, text: r.get(5)? })
        })?;
        rows.collect()
    }

    pub fn last_seq(&self) -> rusqlite::Result<i64> {
        self.conn.query_row("SELECT coalesce(max(seq), 0) FROM events", [], |r| r.get(0))
    }

    /// Hands an agent everything new since it last asked, and remembers where it got to.
    pub fn take_inbox(&mut self, agent: &str) -> rusqlite::Result<Vec<AgentEvent>> {
        let cursor: i64 = self
            .conn
            .query_row("SELECT seq FROM inbox_cursors WHERE agent = ?1", [agent], |r| r.get(0))
            .optional()?
            .unwrap_or(0);
        let events = self.events_after(Some(agent), cursor, 100)?;
        if let Some(last) = events.last() {
            self.conn.execute(
                "INSERT INTO inbox_cursors (agent, seq) VALUES (?1, ?2) ON CONFLICT(agent) DO UPDATE SET seq = excluded.seq",
                params![agent, last.seq],
            )?;
        }
        Ok(events)
    }

    pub fn list_machines(&self) -> rusqlite::Result<Vec<Machine>> {
        let mut stmt = self.conn.prepare_cached("SELECT id, name, url, added_at FROM machines ORDER BY added_at")?;
        let rows = stmt.query_map([], |r| Ok(Machine { id: r.get(0)?, name: r.get(1)?, url: r.get(2)?, added_at: r.get(3)? }))?;
        rows.collect()
    }

    pub fn add_machine(&mut self, name: &str, url: &str, now: i64) -> rusqlite::Result<Machine> {
        let m = Machine { id: new_id("mach", now), name: name.to_string(), url: url.to_string(), added_at: now };
        self.conn.execute("INSERT INTO machines (id, name, url, added_at) VALUES (?1, ?2, ?3, ?4)", params![m.id, m.name, m.url, m.added_at])?;
        Ok(m)
    }

    pub fn remove_machine(&mut self, id: &str) -> rusqlite::Result<()> {
        self.conn.execute("DELETE FROM machines WHERE id = ?1", [id]).map(|_| ())
    }

    /// Hides a T3 request or question on this board (T3 itself is never written to).
    pub fn dismiss(&mut self, key: &str, now: i64) -> rusqlite::Result<()> {
        self.conn.execute("INSERT OR REPLACE INTO dismissed (key, at) VALUES (?1, ?2)", params![key, now]).map(|_| ())
    }

    pub fn undismiss(&mut self, key: &str) -> rusqlite::Result<()> {
        self.conn.execute("DELETE FROM dismissed WHERE key = ?1", [key]).map(|_| ())
    }

    pub fn dismissed(&self) -> rusqlite::Result<Vec<String>> {
        let mut stmt = self.conn.prepare_cached("SELECT key FROM dismissed")?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        rows.collect()
    }

    pub fn setting(&self, key: &str) -> rusqlite::Result<Option<String>> {
        self.conn.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0)).optional()
    }

    pub fn set_setting(&mut self, key: &str, value: &str) -> rusqlite::Result<()> {
        self.conn
            .execute("INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value", params![key, value])
            .map(|_| ())
    }

    /// Drops what nobody will look at again: resolved posts after 30 days, events after 14.
    pub fn prune(&mut self, now: i64) -> rusqlite::Result<()> {
        let tx = self.conn.transaction()?;
        tx.execute("DELETE FROM posts WHERE resolved_at IS NOT NULL AND resolved_at < ?1", [now - 30 * DAY])?;
        tx.execute("DELETE FROM events WHERE created_at < ?1", [now - 14 * DAY])?;
        tx.execute("DELETE FROM dismissed WHERE at < ?1", [now - 30 * DAY])?;
        tx.execute(
            "DELETE FROM attachments WHERE NOT EXISTS (SELECT 1 FROM posts, json_each(posts.attachments) j WHERE json_extract(j.value, '$[0]') = attachments.id)",
            [],
        )?;
        tx.commit()
    }
}

fn push_event(conn: &Connection, now: i64, agent: &str, kind: &str, post_id: &str, text: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO events (created_at, agent, kind, post_id, text) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![now, agent, kind, post_id, text],
    )
    .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agents::model::{NewImage, NewPost};

    fn valid(message: &str, f: impl FnOnce(&mut NewPost)) -> ValidPost {
        let mut p = NewPost { message: message.into(), agent: Some("codex".into()), repo: Some("base".into()), ..Default::default() };
        f(&mut p);
        p.validate().unwrap()
    }

    #[test]
    fn migrations_are_idempotent_across_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("agents.sqlite3");
        {
            let mut s = Store::open(&path).unwrap();
            s.create_post(&valid("hi", |_| {}), Source::Mcp, "m", 1).unwrap();
        }
        let s = Store::open(&path).unwrap();
        assert_eq!(s.open_posts().unwrap().len(), 1);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        }
    }

    #[test]
    fn question_reply_resolves_and_notifies_the_agent() {
        let mut s = Store::open_in_memory().unwrap();
        let q = s
            .create_post(&valid("Keep 14 or 30 days?", |p| {
                p.state = Some(WorkState::NeedsYou);
                p.choices = vec!["14 days".into(), "30 days".into()];
                p.recommended = Some("30 days".into());
            }), Source::Mcp, "m", 10)
            .unwrap();
        assert_eq!(q.choices.len(), 2);
        assert!(q.resolved_at.is_none());
        let (post, reply) = s.reply(&q.id, YOU, Source::Human, "30 days", true, 20).unwrap();
        assert_eq!(post.resolved_at, Some(20));
        assert_eq!(post.replies, vec![reply]);
        let inbox = s.take_inbox("CODEX").unwrap();
        assert_eq!(inbox.len(), 1);
        assert_eq!((inbox[0].kind.as_str(), inbox[0].text.as_str()), ("reply", "30 days"));
        assert!(s.take_inbox("codex").unwrap().is_empty(), "cursor advanced");
        assert!(s.open_posts().unwrap().is_empty());
        assert_eq!(s.updates(0, 10).unwrap().len(), 1);
    }

    #[test]
    fn agents_replying_to_themselves_do_not_notify() {
        let mut s = Store::open_in_memory().unwrap();
        let q = s.create_post(&valid("q", |p| p.state = Some(WorkState::Blocked)), Source::Mcp, "m", 1).unwrap();
        s.reply(&q.id, "Codex", Source::Mcp, "never mind", true, 2).unwrap();
        assert!(s.take_inbox("codex").unwrap().is_empty());
    }

    #[test]
    fn handoffs_and_checked_off_tasks_reach_agents() {
        let mut s = Store::open_in_memory().unwrap();
        s.create_post(&valid("Please review", |p| p.to = Some("claude".into())), Source::Mcp, "m", 1).unwrap();
        assert_eq!(s.take_inbox("claude").unwrap()[0].kind, "handoff");
        let t = s.create_post(&valid("Rotate the key", |p| p.state = Some(WorkState::Todo)), Source::Mcp, "m", 2).unwrap();
        s.resolve(&t.id, YOU, 3).unwrap();
        assert_eq!(s.take_inbox("codex").unwrap()[0].kind, "todo_done");
        // A person's own task notifies nobody.
        let mine = s.create_post(&valid("Buy milk", |p| {
            p.agent = Some(YOU.into());
            p.state = Some(WorkState::Todo);
        }), Source::Human, "m", 4).unwrap();
        s.resolve(&mine.id, YOU, 5).unwrap();
        assert!(s.events_after(Some(YOU), 0, 10).unwrap().is_empty());
    }

    #[test]
    fn new_status_replaces_the_previous_one_for_the_same_work() {
        let mut s = Store::open_in_memory().unwrap();
        let a = s.create_post(&valid("starting", |_| {}), Source::Mcp, "m", 1).unwrap();
        let other = s.create_post(&valid("elsewhere", |p| p.repo = Some("other".into())), Source::Mcp, "m", 2).unwrap();
        let done = s.create_post(&valid("finished", |p| p.state = Some(WorkState::Done)), Source::Mcp, "m", 3).unwrap();
        assert!(s.get_post(&a.id).unwrap().unwrap().resolved_by.unwrap().starts_with("replaced by"));
        assert!(s.get_post(&other.id).unwrap().unwrap().resolved_at.is_none());
        assert_eq!(done.resolved_at, Some(3));
        let updates = s.updates(0, 10).unwrap();
        assert_eq!(updates.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), vec![done.id.as_str()], "replaced status lines are not updates");
    }

    #[test]
    fn defer_dismiss_and_reopen() {
        let mut s = Store::open_in_memory().unwrap();
        let q = s.create_post(&valid("q", |p| p.state = Some(WorkState::NeedsYou)), Source::Mcp, "m", 1).unwrap();
        s.defer(&q.id, 2).unwrap();
        assert_eq!(s.get_post(&q.id).unwrap().unwrap().state, WorkState::Todo);
        assert!(s.defer(&q.id, 3).is_err());
        s.resolve(&q.id, YOU, 4).unwrap();
        s.reopen(&q.id, 5).unwrap();
        assert!(s.get_post(&q.id).unwrap().unwrap().resolved_at.is_none());
        s.dismiss("t3:req-1", 1).unwrap();
        assert_eq!(s.dismissed().unwrap(), vec!["t3:req-1"]);
        s.undismiss("t3:req-1").unwrap();
        assert!(s.dismissed().unwrap().is_empty());
    }

    #[test]
    fn attachments_are_content_addressed_and_pruned() {
        let mut s = Store::open_in_memory().unwrap();
        let png = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, [0x89, b'P', b'N', b'G', 1, 2, 3]);
        let p = s
            .create_post(&valid("look", |p| {
                p.state = Some(WorkState::NeedsYou);
                p.images = vec![NewImage { data_base64: png.clone() }];
            }), Source::Mcp, "m", 1)
            .unwrap();
        let att = &p.attachments[0];
        assert_eq!(att.id.len(), 64);
        assert_eq!(s.attachment(&att.id).unwrap().unwrap().0, "image/png");
        s.prune(2).unwrap();
        assert!(s.attachment(&att.id).unwrap().is_some(), "still referenced");
        s.resolve(&p.id, YOU, 3).unwrap();
        s.prune(3 + 31 * DAY).unwrap();
        assert!(s.get_post(&p.id).unwrap().is_none());
        assert!(s.attachment(&att.id).unwrap().is_none());
    }

    #[test]
    fn machines_and_settings() {
        let mut s = Store::open_in_memory().unwrap();
        let m = s.add_machine("laptop", "https://laptop.tail1234.ts.net:8443", 1).unwrap();
        assert_eq!(s.list_machines().unwrap(), vec![m.clone()]);
        s.remove_machine(&m.id).unwrap();
        assert!(s.list_machines().unwrap().is_empty());
        assert_eq!(s.setting("api.enabled").unwrap(), None);
        s.set_setting("api.enabled", "true").unwrap();
        s.set_setting("api.enabled", "false").unwrap();
        assert_eq!(s.setting("api.enabled").unwrap().as_deref(), Some("false"));
    }

    #[test]
    fn values_are_bound_not_interpolated() {
        let mut s = Store::open_in_memory().unwrap();
        let p = s.create_post(&valid("'); DROP TABLE posts; --", |_| {}), Source::Http, "m", 1).unwrap();
        assert_eq!(s.get_post(&p.id).unwrap().unwrap().message, "'); DROP TABLE posts; --");
    }
}
