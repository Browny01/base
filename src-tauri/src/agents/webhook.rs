//! Calls an agent back when its post gets an answer, signed the Standard
//! Webhooks way (`webhook-id`, `webhook-timestamp`, `webhook-signature: v1,…`)
//! so receivers can verify it with any Standard Webhooks library.

use super::model::webhook_key;
use super::outbound::{self, Purpose};
use super::secrets::random_hex;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use aws_lc_rs::hmac;

pub struct Signed {
    pub id: String,
    pub timestamp: i64,
    pub signature: String,
}

/// HMAC-SHA256 over `{id}.{timestamp}.{body}` with the decoded `whsec_` key.
pub fn sign(secret: &str, id: &str, timestamp: i64, body: &str) -> Result<String, String> {
    let key = hmac::Key::new(hmac::HMAC_SHA256, &webhook_key(secret)?);
    let tag = hmac::sign(&key, format!("{id}.{timestamp}.{body}").as_bytes());
    Ok(format!("v1,{}", B64.encode(tag.as_ref())))
}

pub fn signed(secret: Option<&str>, body: &str, now_secs: i64) -> Result<Option<Signed>, String> {
    let Some(secret) = secret else { return Ok(None) };
    let id = format!("msg_{}", random_hex(12));
    let signature = sign(secret, &id, now_secs, body)?;
    Ok(Some(Signed { id, timestamp: now_secs, signature }))
}

/// One delivery attempt. Returns the HTTP status; errors never include the body.
pub async fn deliver(url: &str, secret: Option<&str>, body: String, now_secs: i64) -> Result<u16, String> {
    let u = outbound::parse_url(url)?;
    let client = outbound::client(&u, Purpose::Callback).await?;
    let mut req = client.post(u).header("content-type", "application/json");
    if let Some(s) = signed(secret, &body, now_secs)? {
        req = req.header("webhook-id", s.id).header("webhook-timestamp", s.timestamp.to_string()).header("webhook-signature", s.signature);
    }
    let res = req.body(body).send().await.map_err(|e| if e.is_timeout() { "timed out".to_string() } else { "couldn't connect".to_string() })?;
    Ok(res.status().as_u16())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The example from the Standard Webhooks specification.
    #[test]
    fn matches_the_standard_webhooks_test_vector() {
        let sig = sign("whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw", "msg_p5jXN8AQM9LWM0D4loKWxJek", 1614265330, r#"{"test": 2432232314}"#).unwrap();
        assert_eq!(sig, "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=");
    }

    #[test]
    fn unsigned_without_a_secret() {
        assert!(signed(None, "{}", 1).unwrap().is_none());
        let s = signed(Some("whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"), "{}", 5).unwrap().unwrap();
        assert!(s.id.starts_with("msg_") && s.signature.starts_with("v1,"));
    }

    #[tokio::test]
    async fn refuses_private_callback_targets() {
        assert!(deliver("http://127.0.0.1:9/hook", None, "{}".into(), 0).await.is_err());
        assert!(deliver("http://169.254.169.254/latest", None, "{}".into(), 0).await.is_err());
    }
}
