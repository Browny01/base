//! Request checks for the Agent API.
//!
//! Browsers can be made to send requests to localhost and the tailnet by any
//! site, so (like Bodo) we only accept Host names an attacker can't point at
//! us through DNS, require any Origin to match the Host, and refuse
//! cross-site fetches. Requests that didn't come straight from this machine,
//! including ones forwarded by `tailscale serve`, need the bearer token.

use super::secrets::secrets_equal;
use hyper::header::{HeaderMap, AUTHORIZATION, HOST, ORIGIN};
use std::net::{IpAddr, SocketAddr};

/// Names that DNS rebinding can't produce: IP literals, single-label names, `*.ts.net`, `*.local`, `*.localhost`.
pub fn trusted_hostname(hostname: &str) -> bool {
    let h = hostname.trim_end_matches('.').to_ascii_lowercase();
    if h.is_empty() || !h.chars().all(|c| c.is_ascii_alphanumeric() || "-.:[]".contains(c)) {
        return false;
    }
    if h.starts_with('[') || h.parse::<IpAddr>().is_ok() || !h.contains('.') {
        return true;
    }
    h.ends_with(".ts.net") || h.ends_with(".local") || h.ends_with(".localhost")
}

/// `host[:port]` → host (keeps IPv6 brackets).
fn hostname_of(host: &str) -> &str {
    if host.starts_with('[') {
        return host.split_once(']').map_or(host, |(h, _)| h).trim_start_matches('[');
    }
    host.rsplit_once(':').filter(|(_, p)| p.chars().all(|c| c.is_ascii_digit())).map_or(host, |(h, _)| h)
}

fn header(h: &HeaderMap, name: impl hyper::header::AsHeaderName) -> Option<&str> {
    h.get(name).and_then(|v| v.to_str().ok())
}

/// Why a request must be refused, or `None` when it may proceed.
pub fn reject_cross_site(h: &HeaderMap) -> Option<&'static str> {
    let Some(host) = header(h, HOST).map(str::to_ascii_lowercase) else {
        return Some("Missing Host header.");
    };
    if !trusted_hostname(hostname_of(&host)) {
        return Some("Untrusted Host header.");
    }
    if let Some(origin) = header(h, ORIGIN) {
        let origin_host = reqwest::Url::parse(origin).ok().and_then(|u| {
            let host = u.host_str()?.to_ascii_lowercase();
            Some(match u.port() {
                Some(p) => format!("{host}:{p}"),
                None => host,
            })
        });
        if origin_host.as_deref() != Some(host.as_str()) {
            return Some("Cross-origin requests are not allowed.");
        }
    } else if header(h, "sec-fetch-site") == Some("cross-site") {
        return Some("Cross-site requests are not allowed.");
    }
    None
}

/// Loopback peers with no proxy headers are this machine's own agents.
pub fn is_remote(peer: SocketAddr, h: &HeaderMap) -> bool {
    let forwarded = ["x-forwarded-for", "forwarded", "x-real-ip", "tailscale-user-login", "tailscale-user-name"].iter().any(|n| h.contains_key(*n));
    let loopback_host = header(h, HOST).map(|v| hostname_of(&v.to_ascii_lowercase()).to_string()).is_some_and(|n| {
        n == "localhost" || n.ends_with(".localhost") || n.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback()) || n == "::1"
    });
    !peer.ip().is_loopback() || forwarded || !loopback_host
}

pub fn bearer_ok(h: &HeaderMap, token: &str) -> bool {
    header(h, AUTHORIZATION)
        .and_then(|v| v.strip_prefix("Bearer ").or_else(|| v.strip_prefix("bearer ")))
        .is_some_and(|given| secrets_equal(given.trim(), token))
}

#[cfg(test)]
mod tests {
    use super::*;
    use hyper::header::HeaderValue;

    fn headers(pairs: &[(&'static str, &str)]) -> HeaderMap {
        let mut h = HeaderMap::new();
        for (k, v) in pairs {
            h.insert(*k, HeaderValue::from_str(v).unwrap());
        }
        h
    }

    #[test]
    fn hosts() {
        for ok in ["127.0.0.1:3737", "localhost:3737", "[::1]:3737", "box", "box.tail1234.ts.net:8443", "mac.local", "100.64.1.2"] {
            assert!(reject_cross_site(&headers(&[("host", ok)])).is_none(), "{ok}");
        }
        for bad in ["evil.com", "127.0.0.1.nip.io", "base.attacker.net:3737"] {
            assert!(reject_cross_site(&headers(&[("host", bad)])).is_some(), "{bad}");
        }
        assert!(reject_cross_site(&HeaderMap::new()).is_some());
    }

    #[test]
    fn origins() {
        assert!(reject_cross_site(&headers(&[("host", "127.0.0.1:3737"), ("origin", "http://127.0.0.1:3737")])).is_none());
        assert!(reject_cross_site(&headers(&[("host", "127.0.0.1:3737"), ("origin", "https://evil.com")])).is_some());
        assert!(reject_cross_site(&headers(&[("host", "127.0.0.1:3737"), ("origin", "null")])).is_some());
        assert!(reject_cross_site(&headers(&[("host", "127.0.0.1:3737"), ("sec-fetch-site", "cross-site")])).is_some());
        assert!(reject_cross_site(&headers(&[("host", "127.0.0.1:3737"), ("sec-fetch-site", "same-origin")])).is_none());
    }

    #[test]
    fn remote_detection_and_tokens() {
        let local: SocketAddr = "127.0.0.1:5000".parse().unwrap();
        let tailnet: SocketAddr = "100.64.0.9:5000".parse().unwrap();
        assert!(!is_remote(local, &headers(&[("host", "127.0.0.1:3737")])));
        assert!(!is_remote(local, &headers(&[("host", "localhost:3737")])));
        assert!(is_remote(local, &headers(&[("host", "box.tail1234.ts.net"), ("tailscale-user-login", "me@example.com")])));
        assert!(is_remote(local, &headers(&[("host", "127.0.0.1:3737"), ("x-forwarded-for", "100.64.0.9")])));
        assert!(is_remote(local, &headers(&[("host", "box.tail1234.ts.net")])));
        assert!(is_remote(tailnet, &headers(&[("host", "127.0.0.1:3737")])));
        assert!(bearer_ok(&headers(&[("authorization", "Bearer base_x")]), "base_x"));
        assert!(!bearer_ok(&headers(&[("authorization", "Bearer base_y")]), "base_x"));
        assert!(!bearer_ok(&HeaderMap::new(), "base_x"));
    }
}
