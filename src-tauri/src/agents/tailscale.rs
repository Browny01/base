//! Reads `tailscale status --json` so the Connect dialog can show the tailnet
//! address. Base never runs `tailscale serve` itself; it shows the command.

use serde::Serialize;
use std::process::Stdio;
use std::time::Duration;

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct TailscaleInfo {
    pub installed: bool,
    pub running: bool,
    /// MagicDNS name without the trailing dot, e.g. `box.tail1234.ts.net`.
    pub dns_name: Option<String>,
    pub ipv4: Option<String>,
}

pub fn parse_status(json: &str) -> TailscaleInfo {
    let v: serde_json::Value = serde_json::from_str(json).unwrap_or_default();
    let me = v.get("Self");
    let dns = me.and_then(|s| s.get("DNSName")).and_then(serde_json::Value::as_str).map(|d| d.trim_end_matches('.').to_string()).filter(|d| !d.is_empty());
    let ipv4 = me
        .and_then(|s| s.get("TailscaleIPs"))
        .and_then(serde_json::Value::as_array)
        .and_then(|ips| ips.iter().filter_map(serde_json::Value::as_str).find(|ip| ip.parse::<std::net::Ipv4Addr>().is_ok()))
        .map(String::from);
    TailscaleInfo { installed: true, running: v.get("BackendState").and_then(serde_json::Value::as_str) == Some("Running"), dns_name: dns, ipv4 }
}

pub async fn status() -> TailscaleInfo {
    let cmd = tokio::process::Command::new("tailscale")
        .args(["status", "--json"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .output();
    match tokio::time::timeout(Duration::from_secs(5), cmd).await {
        Ok(Ok(out)) if out.status.success() => parse_status(&String::from_utf8_lossy(&out.stdout)),
        Ok(Ok(_)) => TailscaleInfo { installed: true, ..Default::default() },
        _ => TailscaleInfo::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_status() {
        let info = parse_status(r#"{"BackendState":"Running","Self":{"DNSName":"box.tail1234.ts.net.","TailscaleIPs":["fd7a:115c:a1e0::1","100.64.0.7"]}}"#);
        assert_eq!(info, TailscaleInfo { installed: true, running: true, dns_name: Some("box.tail1234.ts.net".into()), ipv4: Some("100.64.0.7".into()) });
        assert!(!parse_status(r#"{"BackendState":"Stopped"}"#).running);
    }
}
