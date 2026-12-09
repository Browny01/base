//! Outbound requests from the agent board: polling other machines and
//! calling agents back. Both are SSRF-checked here.
//!
//! - Machines are URLs the user typed. They may be on the tailnet or the LAN,
//!   never loopback, link-local (cloud metadata) or unspecified addresses.
//! - Callback URLs come from agents, so they are stricter: tailnet addresses
//!   (http or https) or public addresses over https only.
//!
//! The host is resolved once, every address is checked, and the request is
//! pinned to the checked address, so DNS can't be rebound between the check
//! and the connection. Redirects are not followed.
//!
//! PR #14 (security/pqc-hardening) adds a hybrid post-quantum TLS client in
//! `net.rs`; once it merges, `client()` should build on it.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::time::Duration;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Purpose {
    /// A machine the user added in Settings.
    Machine,
    /// A `callbackUrl` an agent supplied.
    Callback,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum IpClass {
    Loopback,
    LinkLocal,
    Unspecified,
    Private,
    /// Tailscale: 100.64.0.0/10 and fd7a:115c:a1e0::/48.
    Tailnet,
    Public,
}

fn v4_mapped(v6: Ipv6Addr) -> Option<Ipv4Addr> {
    v6.to_ipv4_mapped().or_else(|| {
        let s = v6.segments();
        // NAT64 (64:ff9b::/96) wraps a v4 address too.
        (s[0] == 0x64 && s[1] == 0xff9b && s[2..6] == [0, 0, 0, 0]).then(|| Ipv4Addr::new((s[6] >> 8) as u8, s[6] as u8, (s[7] >> 8) as u8, s[7] as u8))
    })
}

pub fn classify(ip: IpAddr) -> IpClass {
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            if v4.is_loopback() {
                IpClass::Loopback
            } else if v4.is_link_local() {
                IpClass::LinkLocal
            } else if v4.is_unspecified() || v4.is_broadcast() || v4.is_multicast() || o[0] == 0 || o[0] >= 240 {
                IpClass::Unspecified
            } else if o[0] == 100 && (o[1] & 0xc0) == 64 {
                IpClass::Tailnet
            } else if v4.is_private() || (o[0] == 192 && o[1] == 0 && o[2] == 0) || (o[0] == 198 && (o[1] & 0xfe) == 18) {
                IpClass::Private
            } else {
                IpClass::Public
            }
        }
        IpAddr::V6(v6) => {
            if let Some(v4) = v4_mapped(v6) {
                return classify(IpAddr::V4(v4));
            }
            let s = v6.segments();
            if v6.is_loopback() {
                IpClass::Loopback
            } else if v6.is_unspecified() || v6.is_multicast() {
                IpClass::Unspecified
            } else if (s[0] & 0xffc0) == 0xfe80 {
                IpClass::LinkLocal
            } else if s[0] == 0xfd7a && s[1] == 0x115c && s[2] == 0xa1e0 {
                IpClass::Tailnet
            } else if (s[0] & 0xfe00) == 0xfc00 || (s[0] & 0xffc0) == 0xfec0 {
                IpClass::Private
            } else {
                IpClass::Public
            }
        }
    }
}

pub fn ip_allowed(ip: IpAddr, purpose: Purpose, https: bool) -> bool {
    match (classify(ip), purpose) {
        (IpClass::Loopback | IpClass::LinkLocal | IpClass::Unspecified, _) => false,
        (IpClass::Tailnet, _) => true,
        (IpClass::Private, Purpose::Machine) => true,
        (IpClass::Private, Purpose::Callback) => false,
        (IpClass::Public, Purpose::Machine) => true,
        (IpClass::Public, Purpose::Callback) => https,
    }
}

/// Parses and checks the URL's shape (scheme, no credentials) without resolving it.
pub fn parse_url(url: &str) -> Result<reqwest::Url, String> {
    let u = reqwest::Url::parse(url.trim()).map_err(|_| "not a valid URL".to_string())?;
    if !matches!(u.scheme(), "http" | "https") {
        return Err("only http(s) URLs are allowed".into());
    }
    if !u.username().is_empty() || u.password().is_some() {
        return Err("URLs may not contain a user name or password".into());
    }
    if u.host_str().is_none() {
        return Err("URL has no host".into());
    }
    Ok(u)
}

/// Resolves the host and returns the first address, if every address is allowed.
pub async fn resolve_checked(u: &reqwest::Url, purpose: Purpose) -> Result<SocketAddr, String> {
    let host = u.host_str().ok_or("URL has no host")?;
    let host = host.trim_start_matches('[').trim_end_matches(']');
    let port = u.port_or_known_default().unwrap_or(443);
    let https = u.scheme() == "https";
    let addrs: Vec<SocketAddr> = tokio::net::lookup_host((host, port)).await.map_err(|_| "couldn't resolve the host".to_string())?.collect();
    if addrs.is_empty() {
        return Err("couldn't resolve the host".into());
    }
    if let Some(bad) = addrs.iter().find(|a| !ip_allowed(a.ip(), purpose, https)) {
        return Err(match (classify(bad.ip()), purpose) {
            (IpClass::Public, Purpose::Callback) => "callbacks to public addresses must use https".into(),
            _ => "that address isn't allowed (loopback, link-local or private)".into(),
        });
    }
    Ok(addrs[0])
}

/// A client pinned to the checked address, with no redirects and a short timeout.
/// TLS uses the same rustls config as `net.rs` (aws-lc-rs, hybrid X25519MLKEM768).
pub async fn client(u: &reqwest::Url, purpose: Purpose) -> Result<reqwest::Client, String> {
    let addr = resolve_checked(u, purpose).await?;
    let host = u.host_str().ok_or("URL has no host")?;
    reqwest::Client::builder()
        .use_preconfigured_tls(crate::net::tls_config()?)
        .timeout(Duration::from_secs(10))
        .connect_timeout(Duration::from_secs(4))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("Base/", env!("CARGO_PKG_VERSION"), " (agent board)"))
        .resolve(host, addr)
        .build()
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ip(s: &str) -> IpAddr {
        s.parse().unwrap()
    }

    #[test]
    fn classifies_addresses() {
        assert_eq!(classify(ip("127.0.0.1")), IpClass::Loopback);
        assert_eq!(classify(ip("::ffff:127.0.0.1")), IpClass::Loopback);
        assert_eq!(classify(ip("64:ff9b::7f00:1")), IpClass::Loopback);
        assert_eq!(classify(ip("169.254.169.254")), IpClass::LinkLocal);
        assert_eq!(classify(ip("0.0.0.0")), IpClass::Unspecified);
        assert_eq!(classify(ip("100.101.102.103")), IpClass::Tailnet);
        assert_eq!(classify(ip("fd7a:115c:a1e0::1")), IpClass::Tailnet);
        assert_eq!(classify(ip("192.168.1.2")), IpClass::Private);
        assert_eq!(classify(ip("fd00::1")), IpClass::Private);
        assert_eq!(classify(ip("8.8.8.8")), IpClass::Public);
    }

    #[test]
    fn machine_and_callback_policies() {
        assert!(ip_allowed(ip("100.64.0.1"), Purpose::Callback, false));
        assert!(!ip_allowed(ip("8.8.8.8"), Purpose::Callback, false));
        assert!(ip_allowed(ip("8.8.8.8"), Purpose::Callback, true));
        assert!(!ip_allowed(ip("10.0.0.5"), Purpose::Callback, true));
        assert!(ip_allowed(ip("10.0.0.5"), Purpose::Machine, false));
        for p in [Purpose::Machine, Purpose::Callback] {
            assert!(!ip_allowed(ip("127.0.0.1"), p, true));
            assert!(!ip_allowed(ip("169.254.169.254"), p, true));
            assert!(!ip_allowed(ip("::1"), p, true));
        }
    }

    #[test]
    fn url_shape() {
        assert!(parse_url("file:///etc/passwd").is_err());
        assert!(parse_url("https://user:pw@x.ts.net/").is_err());
        assert!(parse_url("https://box.tail1234.ts.net:8443").is_ok());
    }

    #[tokio::test]
    async fn refuses_loopback_hosts_after_resolving() {
        let u = parse_url("http://localhost:3737/api/board").unwrap();
        assert!(resolve_checked(&u, Purpose::Machine).await.is_err());
        let u = parse_url("http://127.0.0.1/").unwrap();
        assert!(client(&u, Purpose::Callback).await.is_err());
        let u = parse_url("http://100.100.1.1:3737/").unwrap();
        assert!(resolve_checked(&u, Purpose::Callback).await.is_ok());
    }
}
