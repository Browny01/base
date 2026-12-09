//! User-initiated fetches for bookmarks and video thumbnails.
//!
//! Only runs when the user adds a bookmark or video. Limits: http(s) only,
//! 10 s timeout, 5 redirects, 1 MB of HTML, 5 MB images. Images (whose URLs come
//! from the fetched page, not the user) may not point at loopback or private
//! network addresses.

use futures_util::StreamExt;
use serde_json::Value;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

const MAX_HTML: usize = 1_000_000;
const MAX_IMAGE: usize = 5_000_000;
const MAX_REDIRECTS: usize = 5;
const UA: &str = "Mozilla/5.0 (compatible; Base/0.3; +link-preview)";

/// TLS client configuration: rustls with the aws-lc-rs provider.
///
/// With the `prefer-post-quantum` feature the provider offers the hybrid
/// X25519MLKEM768 key exchange (X25519 + ML-KEM-768, FIPS 203) first and falls back to
/// classical groups for servers that don't support it, so connections are never
/// weaker than before. Certificate authentication is unchanged (WebPKI; there is no
/// post-quantum WebPKI yet, and that part is controlled by CAs and servers).
pub(crate) fn tls_config() -> Result<rustls::ClientConfig, String> {
    let provider = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
    let roots = rustls::RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.to_vec() };
    let mut cfg = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| e.to_string())?
        .with_root_certificates(roots)
        .with_no_client_auth();
    // reqwest is built without its `http2` feature.
    cfg.alpn_protocols = vec![b"http/1.1".to_vec()];
    Ok(cfg)
}

/// DNS resolver that refuses loopback / private / link-local answers.
///
/// Applied on every connection (including redirect hops and re-resolution), which also
/// closes the DNS-rebinding gap between a pre-flight check and the actual connect.
struct PublicOnlyResolver;

impl reqwest::dns::Resolve for PublicOnlyResolver {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        Box::pin(async move {
            let addrs: Vec<SocketAddr> = tokio::net::lookup_host((name.as_str(), 0)).await?.collect();
            if addrs.is_empty() || addrs.iter().any(|a| is_private(a.ip())) {
                return Err("refusing to connect to a private network address".into());
            }
            Ok(Box::new(addrs.into_iter()) as reqwest::dns::Addrs)
        })
    }
}

/// `allow_private` is true only when the user typed an address that is itself on a
/// private network (e.g. a calendar on their LAN). A public address may never lead to a
/// private one, whether through a redirect or a changed DNS answer.
fn client(allow_private: bool) -> Result<reqwest::Client, String> {
    let redirect = reqwest::redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() >= MAX_REDIRECTS {
            return attempt.error("too many redirects");
        }
        if !allow_private {
            if let Some(ip) = attempt.url().host_str().and_then(literal_ip) {
                if is_private(ip) {
                    return attempt.error("redirect to a private network address refused");
                }
            }
        }
        attempt.follow()
    });
    let mut b = reqwest::Client::builder()
        .use_preconfigured_tls(tls_config()?)
        .timeout(Duration::from_secs(10))
        .redirect(redirect)
        .user_agent(UA);
    if !allow_private {
        b = b.dns_resolver(Arc::new(PublicOnlyResolver));
    }
    b.build().map_err(|e| e.to_string())
}

fn parse_http(url: &str) -> Result<reqwest::Url, String> {
    let u = reqwest::Url::parse(url).map_err(|e| e.to_string())?;
    match u.scheme() {
        "http" | "https" => Ok(u),
        _ => Err("only http(s) URLs can be fetched".into()),
    }
}

/// `host_str` keeps the brackets of IPv6 literals.
fn literal_ip(host: &str) -> Option<IpAddr> {
    host.trim_start_matches('[').trim_end_matches(']').parse().ok()
}

fn is_private_v4(v4: Ipv4Addr) -> bool {
    let o = v4.octets();
    v4.is_loopback()
        || v4.is_private()
        || v4.is_link_local()
        || v4.is_unspecified()
        || v4.is_broadcast()
        || o[0] == 0 // 0.0.0.0/8 "this network"
        || (o[0] == 100 && (o[1] & 0xc0) == 64) // 100.64.0.0/10 carrier-grade NAT
        || (o[0] == 192 && o[1] == 0 && o[2] == 0) // 192.0.0.0/24 IETF protocol assignments
        || (o[0] == 198 && (o[1] & 0xfe) == 18) // 198.18.0.0/15 benchmarking
        || v4.is_multicast()
        || o[0] >= 240 // reserved
}

fn is_private(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_private_v4(v4),
        IpAddr::V6(v6) => {
            // `::ffff:127.0.0.1` and `64:ff9b::7f00:1` reach the IPv4 address underneath.
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_private_v4(v4);
            }
            let s = v6.segments();
            if s[..6] == [0x64, 0xff9b, 0, 0, 0, 0] {
                let [a, b] = [s[6].to_be_bytes(), s[7].to_be_bytes()];
                return is_private_v4(Ipv4Addr::new(a[0], a[1], b[0], b[1]));
            }
            v6.is_loopback() || v6.is_unspecified() || v6.is_multicast() || (s[0] & 0xfe00) == 0xfc00 || (s[0] & 0xffc0) == 0xfe80
        }
    }
}

/// Resolves the URL's host and reports whether any answer is private.
async fn resolves_private(u: &reqwest::Url) -> Result<bool, String> {
    let host = u.host_str().ok_or("URL has no host")?;
    if let Some(ip) = literal_ip(host) {
        return Ok(is_private(ip));
    }
    let port = u.port_or_known_default().unwrap_or(443);
    let addrs = tokio::net::lookup_host((host, port)).await.map_err(|e| e.to_string())?;
    Ok(addrs.into_iter().any(|a| is_private(a.ip())))
}

async fn ensure_public(u: &reqwest::Url) -> Result<(), String> {
    if resolves_private(u).await? {
        return Err("refusing to fetch a private network address".into());
    }
    Ok(())
}

async fn read_limited(res: reqwest::Response, max: usize) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut stream = res.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| e.to_string())?;
        let room = max.saturating_sub(out.len());
        out.extend_from_slice(&chunk[..chunk.len().min(room)]);
        if out.len() >= max {
            break;
        }
    }
    Ok(out)
}

pub async fn fetch_text(url: &str) -> Result<Value, String> {
    let u = parse_http(url)?;
    // The address the user typed may be on their own network; where it redirects may not.
    let allow_private = resolves_private(&u).await?;
    let res = client(allow_private)?.get(u).header("Accept", "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5").send().await.map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status().as_u16()));
    }
    let final_url = res.url().to_string();
    let content_type = res.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let body = read_limited(res, MAX_HTML).await?;
    Ok(serde_json::json!({ "url": final_url, "contentType": content_type, "body": String::from_utf8_lossy(&body) }))
}

pub async fn fetch_image(url: &str) -> Result<(String, Vec<u8>), String> {
    let u = parse_http(url)?;
    ensure_public(&u).await?;
    let res = client(false)?.get(u).header("Accept", "image/*").send().await.map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status().as_u16()));
    }
    let mime = res.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").split(';').next().unwrap_or("").trim().to_string();
    if !mime.starts_with("image/") || mime == "image/svg+xml" {
        return Err("not a raster image".into());
    }
    let bytes = read_limited(res, MAX_IMAGE + 1).await?;
    if bytes.len() > MAX_IMAGE {
        return Err("image too large".into());
    }
    Ok((mime, bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_non_http_and_private_addresses() {
        assert!(parse_http("file:///etc/passwd").is_err());
        assert!(parse_http("javascript:alert(1)").is_err());
        assert!(parse_http("https://example.com").is_ok());
        assert!(is_private("127.0.0.1".parse().unwrap()));
        assert!(is_private("192.168.1.1".parse().unwrap()));
        assert!(is_private("10.0.0.5".parse().unwrap()));
        assert!(is_private("::1".parse().unwrap()));
        assert!(!is_private("93.184.216.34".parse().unwrap()));
    }

    #[test]
    fn private_check_sees_through_ipv6_wrappers_and_odd_ranges() {
        for ip in ["::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:169.254.169.254", "64:ff9b::7f00:1", "0.1.2.3", "224.0.0.1", "255.255.255.255", "198.18.0.1", "fe80::1", "fd00::1", "ff02::1"] {
            assert!(is_private(ip.parse().unwrap()), "{ip} should be private");
        }
        for ip in ["8.8.8.8", "2606:4700:4700::1111", "::ffff:8.8.8.8", "64:ff9b::808:808"] {
            assert!(!is_private(ip.parse().unwrap()), "{ip} should be public");
        }
        assert_eq!(literal_ip("[::1]"), Some("::1".parse().unwrap()));
        assert_eq!(literal_ip("example.com"), None);
    }

    #[test]
    fn tls_offers_hybrid_post_quantum_key_exchange_first() {
        let provider = rustls::crypto::aws_lc_rs::default_provider();
        let groups: Vec<String> = provider.kx_groups.iter().map(|g| format!("{:?}", g.name())).collect();
        assert_eq!(groups.first().map(String::as_str), Some("X25519MLKEM768"), "{groups:?}");
        // Classical groups remain as fallbacks for servers without ML-KEM.
        assert!(groups.iter().any(|g| g == "X25519") && groups.iter().any(|g| g == "secp256r1"), "{groups:?}");
        let cfg = tls_config().unwrap();
        assert_eq!(cfg.alpn_protocols, vec![b"http/1.1".to_vec()]);
        assert!(client(false).is_ok() && client(true).is_ok());
    }

    #[tokio::test]
    async fn resolver_and_pre_check_refuse_private_hosts() {
        // `localhost` resolves to loopback without touching the network.
        let u = parse_http("http://localhost:9/").unwrap();
        assert!(ensure_public(&u).await.is_err());
        assert!(fetch_image("http://localhost:9/x.png").await.is_err());
        assert!(fetch_image("http://[::ffff:127.0.0.1]:9/x.png").await.is_err());
        // The guarded client rejects it at connect time too (not only at the pre-check).
        let err = client(false).unwrap().get("http://localhost:9/").send().await.unwrap_err();
        assert!(format!("{err:?}").contains("private network"), "{err:?}");
    }

    /// Live check (needs the internet): `cargo test --manifest-path src-tauri/Cargo.toml -- --ignored live_`
    /// Opens a TLS connection with the app's own config and reports the negotiated key exchange.
    #[test]
    #[ignore]
    fn live_handshake_negotiates_hybrid_kex_with_a_pq_capable_server() {
        use std::io::{Read, Write};
        let host = "pq.cloudflareresearch.com";
        let mut conn = rustls::ClientConnection::new(Arc::new(tls_config().unwrap()), host.try_into().unwrap()).unwrap();
        let mut tcp = std::net::TcpStream::connect((host, 443)).unwrap();
        tcp.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        let mut tls = rustls::Stream::new(&mut conn, &mut tcp);
        tls.write_all(format!("GET / HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n").as_bytes()).unwrap();
        let mut first = [0u8; 16];
        tls.read_exact(&mut first).unwrap();
        let group = conn.negotiated_key_exchange_group().map(|g| format!("{:?}", g.name()));
        eprintln!("negotiated key exchange: {group:?}");
        assert_eq!(group.as_deref(), Some("X25519MLKEM768"));
    }
}
