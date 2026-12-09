//! Random ids, tokens and the secrets file.
//!
//! Base has no OS keychain integration yet, so secrets (the API token, tokens
//! for other machines, agent callback secrets) live in one JSON file that only
//! the user can read (0600, in a 0700 directory on Unix). Nothing here is ever
//! logged.

use aws_lc_rs::rand::{SecureRandom, SystemRandom};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use subtle::ConstantTimeEq;

pub fn random_hex(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    SystemRandom::new().fill(&mut buf).expect("system RNG unavailable");
    buf.iter().map(|b| format!("{b:02x}")).collect()
}

/// Time-ordered id: `<prefix>_<ms hex><random>`.
pub fn new_id(prefix: &str, now_ms: i64) -> String {
    format!("{prefix}_{now_ms:012x}{}", random_hex(6))
}

/// Compares two secrets in constant time for equal-length inputs.
pub fn secrets_equal(a: &str, b: &str) -> bool {
    a.len() == b.len() && bool::from(a.as_bytes().ct_eq(b.as_bytes()))
}

/// Creates a directory that only the owner can enter.
pub fn private_dir(dir: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    restrict(dir, 0o700)
}

/// Owner-only permissions on Unix. Windows ACLs on the per-user app data dir already restrict access.
pub fn restrict(path: &Path, mode: u32) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode))?;
    }
    #[cfg(not(unix))]
    let _ = (path, mode);
    Ok(())
}

pub struct SecretStore {
    path: PathBuf,
    map: BTreeMap<String, String>,
}

const API_TOKEN: &str = "api-token";

impl SecretStore {
    pub fn open(path: PathBuf) -> Result<Self, String> {
        let map = match std::fs::read_to_string(&path) {
            Ok(s) => serde_json::from_str(&s).map_err(|_| "secrets file is damaged".to_string())?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => BTreeMap::new(),
            Err(e) => return Err(e.to_string()),
        };
        Ok(Self { path, map })
    }

    pub fn get(&self, key: &str) -> Option<&str> {
        self.map.get(key).map(String::as_str)
    }

    pub fn set(&mut self, key: &str, value: Option<String>) -> Result<(), String> {
        match value {
            Some(v) => self.map.insert(key.to_string(), v),
            None => self.map.remove(key),
        };
        self.save()
    }

    /// The bearer token agents use from other machines; created on first use.
    pub fn api_token(&mut self) -> Result<String, String> {
        if let Some(t) = self.get(API_TOKEN) {
            return Ok(t.to_string());
        }
        self.rotate_api_token()
    }

    pub fn rotate_api_token(&mut self) -> Result<String, String> {
        let token = format!("base_{}", random_hex(32));
        self.set(API_TOKEN, Some(token.clone()))?;
        Ok(token)
    }

    /// Writes a 0600 temp file, then renames it over the old one.
    fn save(&self) -> Result<(), String> {
        let json = serde_json::to_string(&self.map).map_err(|e| e.to_string())?;
        let tmp = self.path.with_extension("tmp");
        write_private(&tmp, json.as_bytes()).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &self.path).map_err(|e| e.to_string())
    }
}

fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut f = opts.open(path)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    restrict(path, 0o600)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_unique_and_ordered() {
        let a = new_id("post", 1);
        let b = new_id("post", 2);
        assert!(a < b);
        assert_ne!(new_id("post", 1), new_id("post", 1));
        assert!(a.starts_with("post_"));
    }

    #[test]
    fn compares_in_constant_time() {
        assert!(secrets_equal("base_abc", "base_abc"));
        assert!(!secrets_equal("base_abc", "base_abd"));
        assert!(!secrets_equal("base_abc", "base_ab"));
    }

    #[test]
    fn token_persists_with_owner_only_permissions() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("secrets.json");
        let token = SecretStore::open(path.clone()).unwrap().api_token().unwrap();
        assert!(token.starts_with("base_") && token.len() == 5 + 64);
        let mut again = SecretStore::open(path.clone()).unwrap();
        assert_eq!(again.api_token().unwrap(), token);
        assert_ne!(again.rotate_api_token().unwrap(), token);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        }
    }
}
