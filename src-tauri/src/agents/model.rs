//! Agent board types and input validation.
//!
//! Everything an agent sends is untrusted: text is trimmed, stripped of control
//! characters and capped; names and ids are checked against narrow character
//! sets; images are decoded, size-capped and typed by their magic bytes.

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::{Deserialize, Serialize};

pub const MAX_MESSAGE: usize = 4_000;
pub const MAX_DETAILS: usize = 16_000;
pub const MAX_TOPIC: usize = 120;
pub const MAX_CHOICES: usize = 9;
pub const MAX_CHOICE: usize = 200;
pub const MAX_TOUCHES: usize = 20;
pub const MAX_TOUCH: usize = 200;
pub const MAX_IMAGES: usize = 4;
pub const MAX_IMAGE_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_URL: usize = 2_000;

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "kebab-case")]
pub enum WorkState {
    Working,
    NeedsYou,
    Blocked,
    Todo,
    Done,
    Note,
}

impl WorkState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Working => "working",
            Self::NeedsYou => "needs-you",
            Self::Blocked => "blocked",
            Self::Todo => "todo",
            Self::Done => "done",
            Self::Note => "note",
        }
    }
    pub fn parse(s: &str) -> Option<Self> {
        serde_json::from_value(serde_json::Value::String(s.to_string())).ok()
    }
    /// Done and note posts are finished the moment they are posted.
    pub fn is_final(self) -> bool {
        matches!(self, Self::Done | Self::Note)
    }
    pub fn asks_human(self) -> bool {
        matches!(self, Self::NeedsYou | Self::Blocked)
    }
}

/// Where a post or reply came from.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Mcp,
    Http,
    Human,
}

impl Source {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Mcp => "mcp",
            Self::Http => "http",
            Self::Human => "human",
        }
    }
    pub fn parse(s: &str) -> Self {
        match s {
            "mcp" => Self::Mcp,
            "human" => Self::Human,
            _ => Self::Http,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentRef {
    pub id: String,
    pub mime: String,
    pub bytes: usize,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
    pub id: String,
    pub post_id: String,
    pub created_at: i64,
    pub author: String,
    pub source: Source,
    pub message: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Post {
    pub id: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub agent: String,
    pub source: Source,
    pub machine: String,
    pub repo: Option<String>,
    pub branch: Option<String>,
    pub topic: Option<String>,
    pub to: Option<String>,
    pub state: WorkState,
    pub message: String,
    pub details: Option<String>,
    pub thread_id: Option<String>,
    pub choices: Vec<String>,
    pub multi_select: bool,
    pub recommended: Option<String>,
    pub attachments: Vec<AttachmentRef>,
    pub touches: Vec<String>,
    pub has_callback: bool,
    pub resolved_at: Option<i64>,
    pub resolved_by: Option<String>,
    pub replies: Vec<Reply>,
}

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct NewImage {
    #[serde(alias = "data_base64", alias = "data")]
    pub data_base64: String,
}

/// A post as received from an agent or the UI, before validation.
#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct NewPost {
    pub message: String,
    pub agent: Option<String>,
    pub state: Option<WorkState>,
    pub repo: Option<String>,
    pub branch: Option<String>,
    pub topic: Option<String>,
    pub to: Option<String>,
    #[serde(alias = "thread_id")]
    pub thread_id: Option<String>,
    pub choices: Vec<String>,
    #[serde(alias = "multi_select")]
    pub multi_select: bool,
    pub recommended: Option<String>,
    pub details: Option<String>,
    pub touches: Vec<String>,
    pub images: Vec<NewImage>,
    #[serde(alias = "callback_url")]
    pub callback_url: Option<String>,
    #[serde(alias = "callback_secret")]
    pub callback_secret: Option<String>,
}

/// An image that passed validation.
#[derive(Clone, Debug, PartialEq)]
pub struct ValidImage {
    pub mime: &'static str,
    pub bytes: Vec<u8>,
}

/// A post that passed validation. Only this type reaches the store.
#[derive(Clone, Debug, PartialEq)]
pub struct ValidPost {
    pub message: String,
    pub agent: String,
    pub state: WorkState,
    pub repo: Option<String>,
    pub branch: Option<String>,
    pub topic: Option<String>,
    pub to: Option<String>,
    pub thread_id: Option<String>,
    pub choices: Vec<String>,
    pub multi_select: bool,
    pub recommended: Option<String>,
    pub details: Option<String>,
    pub touches: Vec<String>,
    pub images: Vec<ValidImage>,
    pub callback_url: Option<String>,
    pub callback_secret: Option<String>,
}

/// Collapses control characters (except newlines and tabs), trims, and caps by characters.
pub fn clean_text(s: &str, max: usize) -> String {
    let cleaned: String = s
        .chars()
        .filter(|c| !c.is_control() || *c == '\n' || *c == '\t')
        .filter(|c| !matches!(c, '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}'))
        .collect();
    cleaned.trim().chars().take(max).collect()
}

fn opt_text(s: Option<&str>, max: usize) -> Option<String> {
    s.map(|v| clean_text(v, max)).filter(|v| !v.is_empty())
}

fn name_ok(s: &str, max: usize, extra: &str) -> bool {
    !s.is_empty() && s.chars().count() <= max && s.chars().all(|c| c.is_ascii_alphanumeric() || extra.contains(c))
}

/// Agent names: letters, digits, space and `._@/-`, 1–64 characters.
pub fn valid_agent(s: &str) -> Result<String, String> {
    let s = s.trim();
    if name_ok(s, 64, " ._@/-") { Ok(s.to_string()) } else { Err("agent must be 1–64 letters, digits, spaces or ._@/-".into()) }
}

/// T3 thread ids are UUIDs; accept any short id that cannot be read as a flag.
pub fn valid_thread_id(s: &str) -> Result<String, String> {
    let s = s.trim();
    let first_ok = s.chars().next().is_some_and(|c| c.is_ascii_alphanumeric());
    if first_ok && name_ok(s, 128, "_-") { Ok(s.to_string()) } else { Err("invalid thread id".into()) }
}

/// Opaque ids we hand out (`post_…`, `rep_…`, machine ids).
pub fn valid_id(s: &str) -> Result<&str, String> {
    if name_ok(s, 64, "_-") { Ok(s) } else { Err("invalid id".into()) }
}

fn opt_name(s: Option<&str>, max: usize, extra: &str, what: &str) -> Result<Option<String>, String> {
    match s.map(str::trim).filter(|v| !v.is_empty()) {
        None => Ok(None),
        Some(v) if name_ok(v, max, extra) => Ok(Some(v.to_string())),
        Some(_) => Err(format!("{what} has characters that aren't allowed")),
    }
}

/// Image type from magic bytes. SVG and anything else is refused.
pub fn sniff_image(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
        [0xFF, 0xD8, 0xFF, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        _ => None,
    }
}

fn decode_image(img: &NewImage) -> Result<ValidImage, String> {
    let raw = img.data_base64.trim();
    let raw = raw.split_once(";base64,").map_or(raw, |(_, d)| d);
    if raw.len() > MAX_IMAGE_BYTES * 4 / 3 + 8 {
        return Err("image is larger than 2 MB".into());
    }
    let bytes = B64.decode(raw).map_err(|_| "image is not valid base64".to_string())?;
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err("image is larger than 2 MB".into());
    }
    let mime = sniff_image(&bytes).ok_or("images must be PNG, JPEG, GIF or WebP")?;
    Ok(ValidImage { mime, bytes })
}

/// Standard Webhooks secrets look like `whsec_<base64>`; the key is 24–64 bytes.
pub fn webhook_key(secret: &str) -> Result<Vec<u8>, String> {
    let b = secret.strip_prefix("whsec_").ok_or("callback secret must start with whsec_")?;
    let key = B64.decode(b).map_err(|_| "callback secret is not valid base64".to_string())?;
    if (24..=64).contains(&key.len()) { Ok(key) } else { Err("callback secret must be 24–64 bytes".into()) }
}

impl NewPost {
    pub fn validate(&self) -> Result<ValidPost, String> {
        let message = clean_text(&self.message, MAX_MESSAGE);
        if message.is_empty() {
            return Err("message is required".into());
        }
        let agent = match self.agent.as_deref().map(str::trim).filter(|a| !a.is_empty()) {
            Some(a) => valid_agent(a)?,
            None => "agent".to_string(),
        };
        let to = match self.to.as_deref().map(|t| t.trim().trim_start_matches('@')).filter(|t| !t.is_empty()) {
            Some(t) => Some(valid_agent(t)?),
            None => None,
        };
        let thread_id = match self.thread_id.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
            Some(t) => Some(valid_thread_id(t)?),
            None => None,
        };
        let mut choices: Vec<String> = Vec::new();
        for c in &self.choices {
            let c = clean_text(c, MAX_CHOICE).replace('\n', " ");
            if !c.is_empty() && !choices.contains(&c) {
                choices.push(c);
            }
        }
        if choices.len() > MAX_CHOICES {
            return Err(format!("at most {MAX_CHOICES} choices"));
        }
        let recommended = opt_text(self.recommended.as_deref(), MAX_CHOICE);
        if let Some(r) = &recommended {
            if !choices.contains(r) {
                return Err("recommended must be one of the choices".into());
            }
        }
        let mut touches: Vec<String> = Vec::new();
        for t in &self.touches {
            let t = clean_text(t, MAX_TOUCH).replace('\n', " ");
            if !t.is_empty() && !touches.contains(&t) {
                touches.push(t);
            }
        }
        if touches.len() > MAX_TOUCHES {
            return Err(format!("at most {MAX_TOUCHES} touches"));
        }
        if self.images.len() > MAX_IMAGES {
            return Err(format!("at most {MAX_IMAGES} images"));
        }
        let images = self.images.iter().map(decode_image).collect::<Result<Vec<_>, _>>()?;
        let callback_url = opt_text(self.callback_url.as_deref(), MAX_URL);
        if let Some(u) = &callback_url {
            let parsed = reqwest::Url::parse(u).map_err(|_| "callbackUrl is not a valid URL".to_string())?;
            if !matches!(parsed.scheme(), "http" | "https") || !parsed.username().is_empty() || parsed.password().is_some() {
                return Err("callbackUrl must be an http(s) URL without credentials".into());
            }
        }
        let callback_secret = self.callback_secret.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(String::from);
        if let Some(s) = &callback_secret {
            webhook_key(s)?;
            if callback_url.is_none() {
                return Err("callbackSecret needs a callbackUrl".into());
            }
        }
        Ok(ValidPost {
            message,
            agent,
            state: self.state.unwrap_or(WorkState::Working),
            repo: opt_name(self.repo.as_deref(), 100, "._/-", "repo")?,
            branch: opt_name(self.branch.as_deref(), 200, "._/+-", "branch")?,
            topic: opt_text(self.topic.as_deref(), MAX_TOPIC).map(|t| t.replace('\n', " ")),
            to,
            thread_id,
            multi_select: self.multi_select && !choices.is_empty(),
            choices,
            recommended,
            details: opt_text(self.details.as_deref(), MAX_DETAILS),
            touches,
            images,
            callback_url,
            callback_secret,
        })
    }
}

/// Validates a reply or note typed by a person or an agent.
pub fn valid_message(s: &str) -> Result<String, String> {
    let m = clean_text(s, MAX_MESSAGE);
    if m.is_empty() { Err("message is required".into()) } else { Ok(m) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn post(message: &str) -> NewPost {
        NewPost { message: message.into(), ..Default::default() }
    }

    #[test]
    fn requires_a_message_and_strips_control_characters() {
        assert!(post("   ").validate().is_err());
        let v = post("  hi\u{0007} there\u{202E}\n ok ").validate().unwrap();
        assert_eq!(v.message, "hi there\n ok");
        assert_eq!(v.agent, "agent");
        assert_eq!(v.state, WorkState::Working);
    }

    #[test]
    fn caps_text_lengths() {
        let v = NewPost { message: "x".repeat(10_000), topic: Some("t".repeat(500)), ..Default::default() }.validate().unwrap();
        assert_eq!(v.message.chars().count(), MAX_MESSAGE);
        assert_eq!(v.topic.unwrap().chars().count(), MAX_TOPIC);
    }

    #[test]
    fn checks_names_ids_and_choices() {
        assert!(NewPost { agent: Some("<script>".into()), ..post("m") }.validate().is_err());
        assert!(NewPost { repo: Some("a b".into()), ..post("m") }.validate().is_err());
        assert!(NewPost { thread_id: Some("--base-dir".into()), ..post("m") }.validate().is_err());
        assert!(NewPost { thread_id: Some("0e8afe34-6b5a-461d-aa34-f4573784e159".into()), ..post("m") }.validate().is_ok());
        let many = (0..10).map(|i| i.to_string()).collect();
        assert!(NewPost { choices: many, ..post("m") }.validate().is_err());
        assert!(NewPost { choices: vec!["a".into()], recommended: Some("b".into()), ..post("m") }.validate().is_err());
        let v = NewPost { choices: vec!["a".into(), "a".into(), " ".into()], to: Some("@codex".into()), multi_select: true, ..post("m") }.validate().unwrap();
        assert_eq!(v.choices, vec!["a"]);
        assert_eq!(v.to.as_deref(), Some("codex"));
        assert!(v.multi_select);
        assert!(!NewPost { multi_select: true, ..post("m") }.validate().unwrap().multi_select);
    }

    #[test]
    fn images_are_sniffed_and_capped() {
        let png = B64.encode([0x89, b'P', b'N', b'G', 0, 0, 0, 0]);
        let v = NewPost { images: vec![NewImage { data_base64: format!("data:image/png;base64,{png}") }], ..post("m") }.validate().unwrap();
        assert_eq!(v.images[0].mime, "image/png");
        let svg = B64.encode(b"<svg onload=alert(1)>");
        assert!(NewPost { images: vec![NewImage { data_base64: svg }], ..post("m") }.validate().is_err());
        let big = B64.encode(vec![0x89u8; MAX_IMAGE_BYTES + 10]);
        assert!(NewPost { images: vec![NewImage { data_base64: big }], ..post("m") }.validate().is_err());
        let five = (0..5).map(|_| NewImage { data_base64: png.clone() }).collect();
        assert!(NewPost { images: five, ..post("m") }.validate().is_err());
    }

    #[test]
    fn callbacks_need_http_urls_and_whsec_secrets() {
        assert!(NewPost { callback_url: Some("file:///etc/passwd".into()), ..post("m") }.validate().is_err());
        assert!(NewPost { callback_url: Some("https://u:p@example.com/".into()), ..post("m") }.validate().is_err());
        assert!(NewPost { callback_secret: Some("whsec_".into() ), callback_url: Some("https://x.ts.net/h".into()), ..post("m") }.validate().is_err());
        let secret = format!("whsec_{}", B64.encode([7u8; 32]));
        assert!(NewPost { callback_secret: Some(secret.clone()), ..post("m") }.validate().is_err());
        assert!(NewPost { callback_secret: Some(secret), callback_url: Some("https://x.ts.net/h".into()), ..post("m") }.validate().is_ok());
    }

    #[test]
    fn work_state_round_trips() {
        for s in ["working", "needs-you", "blocked", "todo", "done", "note"] {
            assert_eq!(WorkState::parse(s).unwrap().as_str(), s);
        }
        assert!(WorkState::parse("nope").is_none());
    }
}
