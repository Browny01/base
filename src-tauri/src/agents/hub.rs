//! The board's shared state: storage, the latest T3 snapshot, other machines,
//! and the change signal that wakes the UI, long-polls and SSE streams.

use super::model::{valid_message, NewPost, Post, Source, WorkState};
use super::secrets::SecretStore;
use super::store::{AgentEvent, Machine, Store, YOU};
use super::t3::{T3Snapshot, T3Status, T3Thread};
use super::{t3cli, webhook};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::sync::{Mutex, RwLock};
use std::time::Duration;
use tokio::sync::watch;

const DAY: i64 = 86_400_000;
const ACTIVE_T3: &[&str] = &["queued", "preparing", "starting", "running", "waiting"];

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Two or more agents on the same repo + branch, pull request or file.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Overlap {
    /// `branch` or `touch`
    pub kind: String,
    pub repo: Option<String>,
    /// The branch, `#123` or a path.
    pub key: String,
    pub members: Vec<OverlapMember>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OverlapMember {
    pub agent: String,
    pub machine: String,
    pub post_id: Option<String>,
    pub thread_id: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct ApiStatus {
    pub enabled: bool,
    pub running: bool,
    pub bind: String,
    pub port: u16,
    pub url: Option<String>,
    pub error: Option<String>,
    pub notify: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MachineView {
    pub id: String,
    pub name: String,
    pub url: String,
    /// `online` · `asleep` (unreachable, shown quietly) · `error` (reachable but refused)
    pub status: String,
    pub error: Option<String>,
    pub last_seen: Option<i64>,
    pub board: Option<RemoteBoard>,
}

/// The part of another machine's board this one mirrors.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RemoteBoard {
    pub machine: String,
    pub needs_you: Vec<Post>,
    pub tasks: Vec<Post>,
    pub working: Vec<Post>,
    pub threads: Vec<T3Thread>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BoardState {
    pub generated_at: i64,
    pub machine: String,
    pub needs_you: Vec<Post>,
    pub tasks: Vec<Post>,
    pub working: Vec<Post>,
    pub updates: Vec<Post>,
    pub t3: T3Snapshot,
    pub overlaps: Vec<Overlap>,
    pub machines: Vec<MachineView>,
    pub dismissed: Vec<String>,
    pub api: ApiStatus,
}

/// Side effects the desktop shell provides (and tests replace).
pub struct Hooks {
    pub on_change: Box<dyn Fn() + Send + Sync>,
    /// Title and body of a desktop notification. Bodies carry repo and topic only.
    pub notify: NotifyFn,
}

pub type NotifyFn = Box<dyn Fn(&str, &str) + Send + Sync>;

/// (kind, repo, normalised key) → (key as shown, members)
type OverlapGroups = BTreeMap<(String, Option<String>, String), (String, Vec<OverlapMember>)>;

pub struct Hub {
    pub machine: String,
    store: Mutex<Store>,
    secrets: Mutex<SecretStore>,
    t3: RwLock<T3Snapshot>,
    remotes: RwLock<BTreeMap<String, MachineView>>,
    seen_requests: Mutex<HashSet<String>>,
    pub api: Mutex<ApiStatus>,
    version: watch::Sender<u64>,
    hooks: Hooks,
}

fn last_segment(repo: &str) -> String {
    repo.rsplit('/').next().unwrap_or(repo).to_ascii_lowercase()
}

/// Groups active work by repo + branch and by touched PRs/paths; keeps groups with two or more agents.
pub fn find_overlaps(posts: &[&Post], threads: &[&T3Thread]) -> Vec<Overlap> {
    let mut groups = OverlapGroups::new();
    let mut add = |kind: &str, repo: Option<&str>, key: String, display: String, m: OverlapMember| {
        let entry = groups.entry((kind.to_string(), repo.map(last_segment), key)).or_insert_with(|| (display, Vec::new()));
        let id = |x: &OverlapMember| x.thread_id.clone().unwrap_or_else(|| format!("{}@{}", x.agent.to_ascii_lowercase(), x.machine));
        if !entry.1.iter().any(|x| id(x) == id(&m)) {
            entry.1.push(m);
        }
    };
    for p in posts {
        let member = || OverlapMember { agent: p.agent.clone(), machine: p.machine.clone(), post_id: Some(p.id.clone()), thread_id: p.thread_id.clone() };
        if let (Some(repo), Some(branch)) = (&p.repo, &p.branch) {
            add("branch", Some(repo), branch.clone(), branch.clone(), member());
        }
        for t in &p.touches {
            let key = t.trim().trim_start_matches("./").to_string();
            add("touch", p.repo.as_deref(), key.to_ascii_lowercase(), key, member());
        }
    }
    for t in threads {
        let member = || OverlapMember { agent: t.provider.clone(), machine: t.machine.clone(), post_id: None, thread_id: Some(t.id.clone()) };
        if let Some(branch) = &t.branch {
            add("branch", Some(&t.repo), branch.clone(), branch.clone(), member());
        }
        for pr in &t.pull_requests {
            let key = format!("#{}", pr.number);
            add("touch", Some(&pr.repository), key.clone(), key, member());
        }
    }
    groups
        .into_iter()
        .filter(|(_, (_, members))| members.len() > 1)
        .map(|((kind, repo, _), (key, members))| Overlap { kind, repo, key, members })
        .collect()
}

impl Hub {
    pub fn new(store: Store, secrets: SecretStore, machine: String, hooks: Hooks) -> Self {
        let api = ApiStatus {
            enabled: store.setting("api.enabled").ok().flatten().as_deref() == Some("true"),
            bind: store.setting("api.bind").ok().flatten().unwrap_or_else(|| "127.0.0.1".into()),
            port: store.setting("api.port").ok().flatten().and_then(|p| p.parse().ok()).unwrap_or(3737),
            notify: store.setting("notify").ok().flatten().as_deref() != Some("false"),
            ..Default::default()
        };
        Self {
            machine,
            store: Mutex::new(store),
            secrets: Mutex::new(secrets),
            t3: RwLock::new(T3Snapshot::empty(T3Status::NotInstalled)),
            remotes: RwLock::new(BTreeMap::new()),
            seen_requests: Mutex::new(HashSet::new()),
            api: Mutex::new(api),
            version: watch::channel(0).0,
            hooks,
        }
    }

    pub fn with_store<T>(&self, f: impl FnOnce(&mut Store) -> rusqlite::Result<T>) -> Result<T, String> {
        let mut s = self.store.lock().map_err(|_| "agent store lock poisoned".to_string())?;
        f(&mut s).map_err(|e| e.to_string())
    }

    fn with_store_res<T>(&self, f: impl FnOnce(&mut Store) -> Result<T, String>) -> Result<T, String> {
        let mut s = self.store.lock().map_err(|_| "agent store lock poisoned".to_string())?;
        f(&mut s)
    }

    pub fn with_secrets<T>(&self, f: impl FnOnce(&mut SecretStore) -> Result<T, String>) -> Result<T, String> {
        let mut s = self.secrets.lock().map_err(|_| "secrets lock poisoned".to_string())?;
        f(&mut s)
    }

    pub fn subscribe(&self) -> watch::Receiver<u64> {
        self.version.subscribe()
    }

    pub fn changed(&self) {
        self.version.send_modify(|v| *v += 1);
        (self.hooks.on_change)();
    }

    /// Waits until `ready` returns something or the timeout passes.
    pub async fn wait_for<T>(&self, timeout: Duration, mut ready: impl FnMut() -> Option<T>) -> Option<T> {
        let mut rx = self.subscribe();
        let deadline = tokio::time::Instant::now() + timeout;
        loop {
            if let Some(v) = ready() {
                return Some(v);
            }
            if tokio::time::timeout_at(deadline, rx.changed()).await.is_err() {
                return ready();
            }
        }
    }

    pub fn t3_snapshot(&self) -> T3Snapshot {
        self.t3.read().map(|s| s.clone()).unwrap_or_else(|_| T3Snapshot::empty(T3Status::NotInstalled))
    }

    /// Stores a new T3 snapshot; returns whether anything changed. New pending requests notify (repo only).
    pub fn set_t3(&self, snap: T3Snapshot) -> bool {
        if self.t3.read().is_ok_and(|cur| *cur == snap) {
            return false;
        }
        let notify = self.api.lock().map(|a| a.notify).unwrap_or(false);
        if let Ok(mut seen) = self.seen_requests.lock() {
            let first = seen.is_empty();
            for t in &snap.threads {
                for r in &t.pending_requests {
                    if seen.insert(r.id.clone()) && !first && notify {
                        (self.hooks.notify)(&format!("Base · {}", t.repo), "T3 is waiting for you");
                    }
                }
            }
        }
        if let Ok(mut cur) = self.t3.write() {
            *cur = snap;
        }
        self.changed();
        true
    }

    pub fn set_remote(&self, view: MachineView) {
        let changed = self.remotes.write().map(|mut r| r.insert(view.id.clone(), view.clone()).as_ref() != Some(&view)).unwrap_or(false);
        if changed {
            self.changed();
        }
    }

    pub fn remote(&self, id: &str) -> Option<MachineView> {
        self.remotes.read().ok().and_then(|r| r.get(id).cloned())
    }

    pub fn forget_remote(&self, id: &str) {
        if let Ok(mut r) = self.remotes.write() {
            r.remove(id);
        }
        self.changed();
    }

    pub fn machines(&self) -> Result<Vec<Machine>, String> {
        self.with_store(|s| s.list_machines())
    }

    /// Everything the board shows. `include_remote` is false for `/api/board`, so machines never mirror each other in a loop.
    pub fn board(&self, include_remote: bool) -> Result<BoardState, String> {
        let now = now_ms();
        let (open, updates, dismissed, machines) =
            self.with_store(|s| Ok((s.open_posts()?, s.updates(now - 3 * DAY, 120)?, s.dismissed()?, s.list_machines()?)))?;
        let t3 = self.t3_snapshot();
        let by_state = |f: fn(WorkState) -> bool| open.iter().filter(|p| f(p.state)).cloned().collect::<Vec<_>>();
        let needs_you = by_state(WorkState::asks_human);
        let tasks = by_state(|s| s == WorkState::Todo);
        let working = by_state(|s| s == WorkState::Working);

        let remotes: Vec<MachineView> = if include_remote {
            let cached = self.remotes.read().map(|r| r.clone()).unwrap_or_default();
            machines
                .into_iter()
                .map(|m| {
                    cached.get(&m.id).cloned().unwrap_or(MachineView {
                        id: m.id,
                        name: m.name,
                        url: m.url,
                        status: "asleep".into(),
                        error: None,
                        last_seen: None,
                        board: None,
                    })
                })
                .collect()
        } else {
            Vec::new()
        };

        let mut active_posts: Vec<&Post> = open.iter().filter(|p| matches!(p.state, WorkState::Working | WorkState::NeedsYou | WorkState::Blocked)).collect();
        let mut active_threads: Vec<&T3Thread> = t3.threads.iter().filter(|t| ACTIVE_T3.contains(&t.run_status.as_str())).collect();
        for b in remotes.iter().filter_map(|m| m.board.as_ref()) {
            active_posts.extend(b.working.iter().chain(&b.needs_you));
            active_threads.extend(b.threads.iter().filter(|t| ACTIVE_T3.contains(&t.run_status.as_str())));
        }
        let overlaps = find_overlaps(&active_posts, &active_threads);

        let api = self.api.lock().map(|a| a.clone()).unwrap_or_default();
        Ok(BoardState { generated_at: now, machine: self.machine.clone(), needs_you, tasks, working, updates, t3, overlaps, machines: remotes, dismissed, api })
    }

    /// Validates and stores a post. Questions notify the desktop with repo and topic only.
    pub fn post(&self, input: &NewPost, source: Source) -> Result<Post, String> {
        let valid = input.validate()?;
        let post = self.with_store(|s| s.create_post(&valid, source, &self.machine, now_ms()))?;
        if let Some(secret) = &valid.callback_secret {
            self.with_secrets(|s| s.set(&format!("callback:{}", post.id), Some(secret.clone())))?;
        }
        if post.state.asks_human() && source != Source::Human && self.api.lock().map(|a| a.notify).unwrap_or(false) {
            let repo = post.repo.as_deref().unwrap_or("an agent");
            (self.hooks.notify)(&format!("Base · {repo}"), post.topic.as_deref().unwrap_or("An agent needs you"));
        }
        self.changed();
        Ok(post)
    }

    /// A note or task typed on the board by the person.
    pub fn post_as_you(&self, message: &str, state: WorkState, repo: Option<String>) -> Result<Post, String> {
        let input = NewPost { message: valid_message(message)?, agent: Some(YOU.into()), state: Some(state), repo, ..Default::default() };
        self.post(&input, Source::Human)
    }

    /// Adds a reply. A person's answer is also sent to the agent's T3 thread (when it runs here) and its callback URL.
    pub fn reply(&self, post_id: &str, author: &str, source: Source, message: &str, resolve: bool) -> Result<Post, String> {
        let message = valid_message(message)?;
        let (post, reply) = self.with_store_res(|s| s.reply(post_id, author, source, &message, resolve, now_ms()))?;
        self.changed();
        if source == Source::Human {
            self.deliver(&post, "reply", &reply.message);
        }
        Ok(post)
    }

    pub fn resolve(&self, post_id: &str, by: &str) -> Result<Post, String> {
        let post = self.with_store_res(|s| s.resolve(post_id, by, now_ms()))?;
        self.changed();
        if post.state == WorkState::Todo && by == YOU && !post.agent.eq_ignore_ascii_case(YOU) {
            self.deliver(&post, "todo_done", "Done");
        }
        Ok(post)
    }

    pub fn reopen(&self, post_id: &str) -> Result<(), String> {
        self.with_store_res(|s| s.reopen(post_id, now_ms()))?;
        self.changed();
        Ok(())
    }

    pub fn defer(&self, post_id: &str) -> Result<(), String> {
        self.with_store_res(|s| s.defer(post_id, now_ms()))?;
        self.changed();
        Ok(())
    }

    pub fn dismiss(&self, key: &str, undo: bool) -> Result<(), String> {
        self.with_store(|s| if undo { s.undismiss(key) } else { s.dismiss(key, now_ms()) })?;
        self.changed();
        Ok(())
    }

    pub fn take_inbox(&self, agent: &str) -> Result<Vec<AgentEvent>, String> {
        self.with_store(|s| s.take_inbox(agent))
    }

    /// Wakes the agent: its T3 thread if T3 runs here, and its callback URL. Runs in the background.
    fn deliver(&self, post: &Post, event: &str, text: &str) {
        let local_thread = post.thread_id.as_ref().filter(|id| self.t3_snapshot().threads.iter().any(|t| &t.id == *id)).cloned();
        if let Some(thread) = local_thread {
            let question = super::t3::snippet(post.topic.as_deref().unwrap_or(&post.message), 120);
            let note = match event {
                "todo_done" => format!("[Base] The task you left is done: \"{question}\""),
                _ => format!("[Base] Answer to \"{question}\": {text}"),
            };
            tauri::async_runtime::spawn(async move {
                if let Err(e) = t3cli::thread_send(&thread, &note).await {
                    eprintln!("[base] couldn't send the answer to the T3 thread: {e}");
                }
            });
        }
        let url = self.with_store(|s| s.callback_url(&post.id)).ok().flatten();
        if let Some(url) = url {
            let secret = self.with_secrets(|s| Ok(s.get(&format!("callback:{}", post.id)).map(String::from))).ok().flatten();
            let body = serde_json::json!({ "type": event, "agent": post.agent, "postId": post.id, "text": text, "at": now_ms() }).to_string();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = webhook::deliver(&url, secret.as_deref(), body, now_ms() / 1000).await {
                    eprintln!("[base] agent callback failed: {e}");
                }
            });
        }
    }

    pub fn set_api(&self, f: impl FnOnce(&mut ApiStatus)) -> ApiStatus {
        let snapshot = match self.api.lock() {
            Ok(mut a) => {
                f(&mut a);
                a.clone()
            }
            Err(_) => return ApiStatus::default(),
        };
        let _ = self.with_store(|s| {
            s.set_setting("api.enabled", if snapshot.enabled { "true" } else { "false" })?;
            s.set_setting("api.bind", &snapshot.bind)?;
            s.set_setting("api.port", &snapshot.port.to_string())?;
            s.set_setting("notify", if snapshot.notify { "true" } else { "false" })
        });
        self.changed();
        snapshot
    }
}

#[cfg(test)]
pub mod testing {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    pub struct Probe {
        pub changes: AtomicUsize,
        pub notes: Mutex<Vec<(String, String)>>,
    }

    pub fn hub() -> (Arc<Hub>, Arc<Probe>, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let probe = Arc::new(Probe { changes: AtomicUsize::new(0), notes: Mutex::new(Vec::new()) });
        let (a, b) = (probe.clone(), probe.clone());
        let hooks = Hooks {
            on_change: Box::new(move || {
                a.changes.fetch_add(1, Ordering::SeqCst);
            }),
            notify: Box::new(move |t, body| b.notes.lock().unwrap().push((t.into(), body.into()))),
        };
        let secrets = SecretStore::open(dir.path().join("secrets.json")).unwrap();
        let hub = Hub::new(Store::open_in_memory().unwrap(), secrets, "box".into(), hooks);
        (Arc::new(hub), probe, dir)
    }
}

#[cfg(test)]
mod tests {
    use super::testing::hub;
    use super::*;
    use crate::agents::t3::{T3PullRequest, T3Request};
    use std::sync::atomic::Ordering;

    fn thread(id: &str, status: &str, branch: Option<&str>) -> T3Thread {
        T3Thread {
            id: id.into(),
            machine: "box".into(),
            repo: "base".into(),
            title: "t".into(),
            provider: "codex".into(),
            branch: branch.map(String::from),
            run_status: status.into(),
            latest_message: None,
            updated_at: "2026-12-08T10:00:00Z".into(),
            pull_requests: Vec::new(),
            pending_requests: Vec::new(),
        }
    }

    #[test]
    fn board_sorts_posts_into_sections() {
        let (hub, probe, _d) = hub();
        let q = NewPost { message: "Which?".into(), agent: Some("codex".into()), state: Some(WorkState::NeedsYou), topic: Some("Retention".into()), repo: Some("base".into()), ..Default::default() };
        hub.post(&q, Source::Mcp).unwrap();
        hub.post_as_you("Rotate keys", WorkState::Todo, None).unwrap();
        hub.post(&NewPost { message: "on it".into(), agent: Some("claude".into()), ..Default::default() }, Source::Mcp).unwrap();
        let b = hub.board(true).unwrap();
        assert_eq!((b.needs_you.len(), b.tasks.len(), b.working.len()), (1, 1, 1));
        assert!(probe.changes.load(Ordering::SeqCst) >= 3);
        // Notifications are off until enabled… (default on) and carry repo + topic only.
        let notes = probe.notes.lock().unwrap().clone();
        assert_eq!(notes, vec![("Base · base".to_string(), "Retention".to_string())]);
    }

    #[test]
    fn overlaps_need_two_different_agents() {
        let mk = |agent: &str, branch: &str, touches: &[&str], thread: Option<&str>| Post {
            id: format!("post_{agent}"),
            created_at: 0,
            updated_at: 0,
            agent: agent.into(),
            source: Source::Mcp,
            machine: "box".into(),
            repo: Some("base".into()),
            branch: Some(branch.into()),
            topic: None,
            to: None,
            state: WorkState::Working,
            message: "m".into(),
            details: None,
            thread_id: thread.map(String::from),
            choices: vec![],
            multi_select: false,
            recommended: None,
            attachments: vec![],
            touches: touches.iter().map(|s| s.to_string()).collect(),
            has_callback: false,
            resolved_at: None,
            resolved_by: None,
            replies: vec![],
        };
        let a = mk("codex", "main", &["src/lib.rs", "#15"], Some("t1"));
        let b = mk("claude", "main", &["./src/lib.rs"], None);
        let mut t = thread("t1", "running", Some("main"));
        t.pull_requests = vec![T3PullRequest { number: 15, repository: "Browny01/base".into(), url: "u".into() }];
        let t2 = thread("t2", "running", Some("feature/x"));
        let o = find_overlaps(&[&a, &b], &[&t, &t2]);
        let branch = o.iter().find(|g| g.kind == "branch").unwrap();
        assert_eq!(branch.key, "main");
        assert_eq!(branch.members.len(), 2, "the post and T3 thread t1 are the same agent");
        assert!(o.iter().any(|g| g.kind == "touch" && g.key == "src/lib.rs"));
        assert!(!o.iter().any(|g| g.key == "#15"), "PR #15 is only touched by one agent (t1)");
        assert!(!o.iter().any(|g| g.key == "feature/x"));
    }

    #[test]
    fn new_t3_requests_notify_once() {
        let (hub, probe, _d) = hub();
        let mut snap = T3Snapshot { status: T3Status::Ok, threads: vec![thread("t1", "waiting", None)], workflow_questions: vec![] };
        assert!(hub.set_t3(snap.clone()));
        assert!(!hub.set_t3(snap.clone()), "unchanged snapshots are ignored");
        snap.threads[0].pending_requests.push(T3Request { id: "r1".into(), thread_id: "t1".into(), kind: "user_input".into(), summary: "s".into(), created_at: "".into() });
        hub.set_t3(snap.clone());
        snap.threads[0].pending_requests.push(T3Request { id: "r2".into(), thread_id: "t1".into(), kind: "user_input".into(), summary: "s".into(), created_at: "".into() });
        hub.set_t3(snap);
        // r1 was the first request seen (startup: no alert), r2 is new.
        assert_eq!(probe.notes.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn waits_for_answers() {
        let (hub, _p, _d) = hub();
        let q = hub.post(&NewPost { message: "q".into(), agent: Some("codex".into()), state: Some(WorkState::NeedsYou), ..Default::default() }, Source::Mcp).unwrap();
        let h2 = hub.clone();
        let id = q.id.clone();
        let waiter = tokio::spawn(async move {
            h2.wait_for(Duration::from_secs(5), || h2.with_store(|s| s.get_post(&id)).ok().flatten().filter(|p| !p.replies.is_empty())).await
        });
        tokio::time::sleep(Duration::from_millis(50)).await;
        hub.reply(&q.id, YOU, Source::Human, "yes", true).unwrap();
        let answered = waiter.await.unwrap().unwrap();
        assert_eq!(answered.replies[0].message, "yes");
        assert!(hub.wait_for(Duration::from_millis(20), || None::<()>).await.is_none());
    }

    #[test]
    fn api_settings_persist_and_default_off() {
        let (hub, _p, _d) = hub();
        let s = hub.api.lock().unwrap().clone();
        assert!(!s.enabled);
        assert_eq!((s.bind.as_str(), s.port), ("127.0.0.1", 3737));
        hub.set_api(|a| a.enabled = true);
        assert_eq!(hub.with_store(|s| s.setting("api.enabled")).unwrap().as_deref(), Some("true"));
    }
}
