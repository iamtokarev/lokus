//! @part-of core
//! Files in a vault that are not notes: pictures, PDFs, spreadsheets saved as CSV.
//!
//! Two things are done with them. They are handed over whole, for the viewer, and they are
//! read as text, so a CSV or a PDF can be shown and searched.

use std::path::Path;

use base64::Engine as _;
use serde_json::{json, Value};

use crate::error::{CoreError, Result};
use crate::vault::Vault;

/// The largest file handed over whole or read as text.
pub const MAX_FILE: usize = 25 * 1024 * 1024;

fn extension(path: &str) -> String {
    Path::new(path)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

/// What a file is, said the way the web says it.
pub fn mime(path: &str) -> &'static str {
    match extension(path).as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "pdf" => "application/pdf",
        "csv" => "text/csv",
        "tsv" => "text/tab-separated-values",
        "json" => "application/json",
        "html" | "htm" => "text/html",
        "txt" | "log" | "md" => "text/plain",
        _ => "application/octet-stream",
    }
}

/// The kind of thing a file is to a person: what the app shows it as.
pub fn kind(path: &str) -> &'static str {
    match extension(path).as_str() {
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "avif" | "bmp" => "image",
        "pdf" => "pdf",
        "csv" | "tsv" => "table",
        "txt" | "log" | "json" | "html" | "htm" | "xml" | "yaml" | "yml" | "toml" => "text",
        _ => "other",
    }
}

fn bytes(vault: &Vault, path: &str) -> Result<Vec<u8>> {
    let abs = vault.resolve(path)?;
    if !abs.is_file() {
        return Err(CoreError::NotFound(path.to_string()));
    }
    let size = std::fs::metadata(&abs)?.len() as usize;
    if size > MAX_FILE {
        return Err(CoreError::BadArgs {
            command: "file".into(),
            message: format!("{path} is larger than 25 MB"),
        });
    }
    Ok(std::fs::read(abs)?)
}

/// A file whole, as base64, with what it is.
pub fn read(vault: &Vault, path: &str) -> Result<Value> {
    let data = bytes(vault, path)?;
    Ok(json!({
        "path": path,
        "size": data.len(),
        "mime": mime(path),
        "kind": kind(path),
        "base64": base64::engine::general_purpose::STANDARD.encode(&data),
    }))
}

/// The words in a file. A PDF gives up its text; a picture or anything else has none, and
/// says so. `from_line` and `max_chars` let a long file be read in parts.
pub fn text(vault: &Vault, path: &str, from_line: usize, max_chars: usize) -> Result<Value> {
    let data = bytes(vault, path)?;
    let whole = match kind(path) {
        "pdf" => pdf_extract::extract_text_from_mem(&data)
            .map_err(|_| CoreError::NotText(path.to_string()))?,
        "image" if extension(path) != "svg" => return Err(CoreError::NotText(path.to_string())),
        _ => String::from_utf8(data).map_err(|_| CoreError::NotText(path.to_string()))?,
    };
    let lines: Vec<&str> = whole.lines().collect();
    let start = from_line.saturating_sub(1).min(lines.len());
    let mut out = String::new();
    let mut end = start;
    for line in &lines[start..] {
        if !out.is_empty() && out.len() + line.len() + 1 > max_chars {
            break;
        }
        out.push_str(line);
        out.push('\n');
        end += 1;
        if out.len() > max_chars {
            // One line longer than the whole allowance is cut, never skipped.
            let mut cut = max_chars;
            while !out.is_char_boundary(cut) {
                cut -= 1;
            }
            out.truncate(cut);
            break;
        }
    }
    Ok(json!({
        "path": path,
        "kind": kind(path),
        "text": out,
        "from_line": start + 1,
        "to_line": end,
        "lines": lines.len(),
        "more": end < lines.len(),
        // A scanned PDF is pictures of pages: it opens, and has no words in it.
        "empty": whole.trim().is_empty(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_long_file_is_read_in_parts_and_a_picture_has_no_words() {
        let dir = tempfile::tempdir().unwrap();
        let vault = Vault::open(dir.path()).unwrap();
        let csv: String = (1..=500).map(|n| format!("row{n},{}\n", n * 2)).collect();
        vault.write_file("data/sales.csv", csv.as_bytes()).unwrap();
        let first = text(&vault, "data/sales.csv", 1, 600).unwrap();
        assert_eq!(first["kind"], "table");
        assert_eq!(first["lines"], 500);
        assert_eq!(first["more"], true);
        let next = first["to_line"].as_u64().unwrap() as usize + 1;
        let second = text(&vault, "data/sales.csv", next, 600).unwrap();
        assert!(second["text"]
            .as_str()
            .unwrap()
            .starts_with(&format!("row{next},")));

        vault
            .write_file("pic.png", &[0x89, b'P', b'N', b'G', 0, 1, 2])
            .unwrap();
        assert!(matches!(
            text(&vault, "pic.png", 1, 100),
            Err(CoreError::NotText(_))
        ));
        let whole = read(&vault, "pic.png").unwrap();
        assert_eq!(
            (whole["mime"].as_str(), whole["kind"].as_str()),
            (Some("image/png"), Some("image"))
        );
        assert!(read(&vault, "missing.pdf").is_err());
    }
}
