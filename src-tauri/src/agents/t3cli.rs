//! Talks back to T3 Code through its `t3` command-line tool.
//!
//! Commands are spawned with argument arrays (never through a shell), ids are
//! validated first, messages go over stdin (so they can't be read as flags and
//! don't show up in `ps`), output is capped and every call has a timeout.
//! Message text is never logged.

use super::model::valid_thread_id;
use super::t3::WorkflowQuestion;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

const TIMEOUT: Duration = Duration::from_secs(20);
const MAX_OUTPUT: usize = 512 * 1024;

#[cfg(windows)]
const NAMES: &[&str] = &["t3.exe", "t3.cmd"];
#[cfg(not(windows))]
const NAMES: &[&str] = &["t3"];

/// Finds `t3` on PATH, then in the usual per-user install folders (GUI apps often get a short PATH).
pub fn find_t3() -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    if let Some(home) = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from) {
        dirs.extend([home.join(".local/bin"), home.join(".bun/bin"), home.join(".t3/bin")]);
    }
    dirs.extend([PathBuf::from("/usr/local/bin"), PathBuf::from("/opt/homebrew/bin")]);
    dirs.iter().flat_map(|d| NAMES.iter().map(move |n| d.join(n))).find(|p| p.is_file())
}

/// Workflow run ids and wait names: short, printable, and never starting with `-`.
pub fn valid_workflow_name(s: &str) -> Result<&str, String> {
    let ok = !s.is_empty()
        && s.len() <= 200
        && !s.starts_with('-')
        && s.chars().all(|c| c.is_ascii_alphanumeric() || "_-:.".contains(c));
    if ok { Ok(s) } else { Err("invalid workflow id".into()) }
}

/// Runs `t3 <args>` with optional stdin; returns stdout.
async fn run(bin: &Path, args: &[&str], stdin: Option<&str>) -> Result<String, String> {
    let mut cmd = tokio::process::Command::new(bin);
    cmd.args(args)
        .stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = cmd.spawn().map_err(|e| format!("couldn't start t3: {e}"))?;
    if let (Some(text), Some(mut pipe)) = (stdin, child.stdin.take()) {
        pipe.write_all(text.as_bytes()).await.map_err(|e| e.to_string())?;
    }
    let mut out = Vec::new();
    let mut err = Vec::new();
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let stderr = child.stderr.take().ok_or("no stderr")?;
    let work = async {
        let (mut so, mut se) = (stdout.take(MAX_OUTPUT as u64), stderr.take(16 * 1024));
        let (a, b) = tokio::join!(so.read_to_end(&mut out), se.read_to_end(&mut err));
        a.and(b).map_err(|e| e.to_string())?;
        child.wait().await.map_err(|e| e.to_string())
    };
    let status = tokio::time::timeout(TIMEOUT, work).await.map_err(|_| "t3 didn't answer in time".to_string())??;
    if !status.success() {
        let first = String::from_utf8_lossy(&err).lines().next().unwrap_or("").chars().take(200).collect::<String>();
        return Err(if first.is_empty() { format!("t3 exited with {status}") } else { format!("t3: {first}") });
    }
    Ok(String::from_utf8_lossy(&out).into_owned())
}

fn bin() -> Result<PathBuf, String> {
    find_t3().ok_or_else(|| "The t3 command isn't installed or isn't on PATH".to_string())
}

/// Sends a message to a T3 thread; a busy thread gets it as its next turn.
pub async fn thread_send(thread_id: &str, message: &str) -> Result<(), String> {
    let id = valid_thread_id(thread_id)?;
    run(&bin()?, &["thread", "send", &id, "-"], Some(message)).await.map(|_| ())
}

/// A thread's state and latest messages, as T3 prints them in JSON.
pub async fn thread_show(thread_id: &str) -> Result<serde_json::Value, String> {
    let id = valid_thread_id(thread_id)?;
    let out = run(&bin()?, &["thread", "show", &id, "--messages", "6", "--json"], None).await?;
    serde_json::from_str(&out).map_err(|_| "t3 returned something that isn't JSON".to_string())
}

/// Answers a workflow question: `{"choice": …}` to the named wait.
pub async fn workflow_signal(run_id: &str, wait_name: &str, choice: &str) -> Result<(), String> {
    let (run_id, wait) = (valid_workflow_name(run_id)?, valid_workflow_name(wait_name)?);
    let value = serde_json::json!({ "choice": choice }).to_string();
    run(&bin()?, &["workflow", "signal", "--run", run_id, "--wait", wait, &value], None).await.map(|_| ())
}

/// Questions workflow runs are waiting on. Empty when T3 or workflows are unavailable.
pub async fn workflow_questions() -> Vec<WorkflowQuestion> {
    let Ok(bin) = bin() else { return Vec::new() };
    match run(&bin, &["workflow", "questions", "--json"], None).await {
        Ok(out) => parse_questions(&out),
        Err(_) => Vec::new(),
    }
}

fn str_of<'a>(o: &'a serde_json::Value, keys: &[&str]) -> Option<&'a str> {
    keys.iter().find_map(|k| o.get(k).and_then(serde_json::Value::as_str)).filter(|s| !s.is_empty())
}

pub fn parse_questions(json: &str) -> Vec<WorkflowQuestion> {
    let v: serde_json::Value = serde_json::from_str(json).unwrap_or_default();
    let list = v.as_array().or_else(|| v.get("questions").and_then(serde_json::Value::as_array)).cloned().unwrap_or_default();
    list.iter()
        .filter_map(|o| {
            let run_id = valid_workflow_name(str_of(o, &["runId", "run_id"])?).ok()?.to_string();
            let wait_name = valid_workflow_name(str_of(o, &["waitName", "wait", "name"])?).ok()?.to_string();
            let choices = o
                .get("choices")
                .and_then(serde_json::Value::as_array)
                .map(|a| a.iter().filter_map(|c| c.as_str().map(|s| super::t3::snippet(s, 200))).take(9).collect())
                .unwrap_or_default();
            Some(WorkflowQuestion {
                run_id,
                wait_name,
                workflow_name: super::t3::snippet(str_of(o, &["workflowName", "workflow"]).unwrap_or("workflow"), 80),
                prompt: super::t3::snippet(str_of(o, &["prompt", "question", "message"]).unwrap_or("Waiting for input"), 1000),
                choices,
                created_at: str_of(o, &["createdAt"]).unwrap_or("").to_string(),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workflow_names_cannot_be_flags() {
        assert!(valid_workflow_name("run_01:abc.def").is_ok());
        assert!(valid_workflow_name("--base-dir").is_err());
        assert!(valid_workflow_name("a b").is_err());
        assert!(valid_workflow_name("").is_err());
    }

    #[test]
    fn rejects_bad_thread_ids_before_spawning() {
        let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
        assert_eq!(rt.block_on(thread_send("-rf", "hi")).unwrap_err(), "invalid thread id");
        assert_eq!(rt.block_on(thread_send("a;rm -rf /", "hi")).unwrap_err(), "invalid thread id");
        assert!(rt.block_on(workflow_signal("--x", "w", "a")).is_err());
    }

    #[test]
    fn parses_workflow_questions_leniently() {
        let qs = parse_questions(r#"{"questions":[{"runId":"run_1","waitName":"pick","workflowName":"release","prompt":"Ship?","choices":["yes","no"]},{"runId":"-bad","waitName":"x"}]}"#);
        assert_eq!(qs.len(), 1);
        assert_eq!((qs[0].run_id.as_str(), qs[0].choices.len()), ("run_1", 2));
        assert!(parse_questions("not json").is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn passes_the_message_on_stdin_not_argv() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let fake = dir.path().join("t3");
        let log = dir.path().join("log");
        std::fs::write(&fake, format!("#!/bin/sh\necho \"$@\" > '{0}'\ncat >> '{0}'\n", log.display())).unwrap();
        std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755)).unwrap();
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(run(&fake, &["thread", "send", "abc", "-"], Some("$(touch pwned); -x"))).unwrap();
        let logged = std::fs::read_to_string(&log).unwrap();
        assert_eq!(logged, "thread send abc -\n$(touch pwned); -x");
        assert!(!dir.path().join("pwned").exists());
    }
}
