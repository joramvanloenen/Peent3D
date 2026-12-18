#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{fs, path::{Path, PathBuf}};
use tauri::{AppHandle, Manager};

const LIBRARY: &str = "material-library-v1.json";
const MAX_LIBRARY_BYTES: u64 = 48 * 1024 * 1024;

fn library_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join(LIBRARY))
}
fn read_library(path: &Path) -> Result<Option<String>, String> {
    match fs::metadata(path) {
        Ok(meta) if meta.len() > MAX_LIBRARY_BYTES => return Err("Material library exceeds 48 MiB".into()),
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    }
    fs::read_to_string(path).map(Some).map_err(|e| e.to_string())
}
fn validate_library(raw: &str) -> Result<(), String> {
    if raw.len() as u64 > MAX_LIBRARY_BYTES { return Err("Material library exceeds 48 MiB".into()); }
    let data: serde_json::Value = serde_json::from_str(raw).map_err(|e| e.to_string())?;
    if data["format"] != "peent3d-material-library" || data["version"] != 1 ||
        !data["materials"].as_array().is_some_and(|a| a.len() <= 80) {
        return Err("Invalid material library".into());
    }
    Ok(())
}
fn write_library(path: &Path, raw: &str) -> Result<(), String> {
    validate_library(raw)?;
    fs::create_dir_all(path.parent().ok_or("Invalid library path")?).map_err(|e| e.to_string())?;
    let temp = path.with_extension("json.tmp");
    fs::write(&temp, raw).map_err(|e| e.to_string())?;
    fs::rename(&temp, path).map_err(|e| e.to_string())
}
#[tauri::command]
async fn read_material_library(app: AppHandle) -> Result<Option<String>, String> {
    let path = library_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(raw) = read_library(&path)? { return Ok(Some(raw)); }
        // Keep legacy Electron recipes. Never delete or overwrite the old file.
        if let Some(root) = path.parent().and_then(Path::parent) {
            for name in ["Peent3D", "peent3d"] {
                let old = root.join(name).join(LIBRARY);
                if let Some(raw) = read_library(&old)? {
                    write_library(&path, &raw)?;
                    return Ok(Some(raw));
                }
            }
        }
        Ok(None)
    }).await.map_err(|e| e.to_string())?
}
#[tauri::command]
async fn write_material_library(app: AppHandle, raw: String) -> Result<(), String> {
    let path = library_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || write_library(&path, &raw))
        .await.map_err(|e| e.to_string())?
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![read_material_library, write_material_library])
        .run(tauri::generate_context!())
        .expect("error while running Peent3D");
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn library_validation() {
        assert!(validate_library(r#"{"format":"peent3d-material-library","version":1,"materials":[]}"#).is_ok());
        assert!(validate_library(r#"{"format":"peent3d-material-library","version":2,"materials":[]}"#).is_err());
        assert!(validate_library("not json").is_err());
    }
}
