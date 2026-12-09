use tauri::WebviewWindow;

#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Operation {
    Read,
    Write { value: String },
    Remove,
}

#[tauri::command]
pub async fn cloud_session(
    window: WebviewWindow,
    key: String,
    operation: Operation,
) -> Result<Option<String>, String> {
    let valid = key
        .strip_prefix("sb-")
        .and_then(|key| key.strip_suffix("-auth-token"))
        .is_some_and(|project| {
            project.len() == 20 && project.bytes().all(|b| b.is_ascii_lowercase())
        });
    if window.label() != "main" || !valid {
        return Err("Invalid cloud session request.".into());
    }
    tauri::async_runtime::spawn_blocking(move || access(&key, operation))
        .await
        .map_err(|_| "Couldn't access the cloud session.".to_string())?
}

#[cfg(target_os = "macos")]
fn access(key: &str, operation: Operation) -> Result<Option<String>, String> {
    use security_framework::passwords::{
        delete_generic_password, get_generic_password, set_generic_password,
    };
    const SERVICE: &str = "app.base.os.cloud-sync";
    const ITEM_NOT_FOUND: i32 = -25300;

    match operation {
        Operation::Read => match get_generic_password(SERVICE, key) {
            Ok(bytes) => String::from_utf8(bytes)
                .map(Some)
                .map_err(|_| "Invalid cloud session.".into()),
            Err(error) if error.code() == ITEM_NOT_FOUND => Ok(None),
            Err(_) => Err("Couldn't read the cloud session from Keychain.".into()),
        },
        Operation::Write { value } => set_generic_password(SERVICE, key, value.as_bytes())
            .map(|()| None)
            .map_err(|_| "Couldn't save the cloud session to Keychain.".into()),
        Operation::Remove => match delete_generic_password(SERVICE, key) {
            Ok(()) => Ok(None),
            Err(error) if error.code() == ITEM_NOT_FOUND => Ok(None),
            Err(_) => Err("Couldn't remove the cloud session from Keychain.".into()),
        },
    }
}

#[cfg(not(target_os = "macos"))]
fn access(_key: &str, operation: Operation) -> Result<Option<String>, String> {
    match operation {
        Operation::Read | Operation::Remove => Ok(None),
        Operation::Write { value } => {
            drop(value);
            Err("Persistent desktop sign-in requires macOS Keychain.".into())
        }
    }
}
