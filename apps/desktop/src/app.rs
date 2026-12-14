//! @part-of desktop
//! Small things the window asks of the app itself: which version it is, opening a web link in
//! the person's browser, and quitting.

use serde_json::{json, Value};
use tauri::AppHandle;

fn fail(code: &str, message: impl Into<String>) -> Value {
    json!({ "code": code, "message": message.into() })
}

/// Which version this is and what it runs on.
#[tauri::command]
pub fn app_about(app: AppHandle) -> Value {
    json!({
        "version": app.package_info().version.to_string(),
        "platform": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
    })
}

/// Open a web page in the person's own browser. Only real web addresses.
#[tauri::command]
pub fn open_web(url: String) -> Result<(), Value> {
    let scheme = url.split(':').next().unwrap_or("").to_ascii_lowercase();
    if !(["https", "http"].contains(&scheme.as_str()) && url[scheme.len()..].starts_with("://")
        || scheme == "mailto" && url.len() > 7)
    {
        return Err(fail("not_web", "That is not a web address."));
    }
    open::that(&url).map_err(|e| fail("no_browser", format!("Could not open your browser: {e}")))
}

#[tauri::command]
pub fn app_quit(app: AppHandle) {
    app.exit(0);
}
