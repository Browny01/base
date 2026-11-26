//! User-initiated fetches for bookmarks and video thumbnails.
//!
//! Only runs when the user adds a bookmark or video. Limits: http(s) only,
//! 10 s timeout, 5 redirects, 1 MB of HTML, 5 MB images. Images (whose URLs come
//! from the fetched page, not the user) may not point at loopback or private
//! network addresses.

use futures_util::StreamExt;
use serde_json::Value;
use std::net::IpAddr;
use std::time::Duration;

const MAX_HTML: usize = 1_000_000;
const MAX_IMAGE: usize = 5_000_000;
const UA: &str = "Mozilla/5.0 (compatible; Base/0.3; +link-preview)";

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::limited(5))
        .user_agent(UA)
        .build()
        .map_err(|e| e.to_string())
}

fn parse_http(url: &str) -> Result<reqwest::Url, String> {
    let u = reqwest::Url::parse(url).map_err(|e| e.to_string())?;
    match u.scheme() {
        "http" | "https" => Ok(u),
        _ => Err("only http(s) URLs can be fetched".into()),
    }
}

fn is_private(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_loopback() || v4.is_private() || v4.is_link_local() || v4.is_unspecified() || v4.is_broadcast() || v4.octets()[0] == 100 && (v4.octets()[1] & 0xc0) == 64,
        IpAddr::V6(v6) => v6.is_loopback() || v6.is_unspecified() || (v6.segments()[0] & 0xfe00) == 0xfc00 || (v6.segments()[0] & 0xffc0) == 0xfe80,
    }
}

async fn ensure_public(u: &reqwest::Url) -> Result<(), String> {
    let host = u.host_str().ok_or("URL has no host")?;
    let port = u.port_or_known_default().unwrap_or(443);
    let addrs = tokio::net::lookup_host((host, port)).await.map_err(|e| e.to_string())?;
    for a in addrs {
        if is_private(a.ip()) {
            return Err("refusing to fetch a private network address".into());
        }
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
    let res = client()?.get(u).header("Accept", "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5").send().await.map_err(|e| e.to_string())?;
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
    let res = client()?.get(u).header("Accept", "image/*").send().await.map_err(|e| e.to_string())?;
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
}
