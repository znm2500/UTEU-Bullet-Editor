#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod library;
mod package;

use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

fn root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_library(app: AppHandle) -> Result<library::Library, String> {
    library::list(&root(&app)?)
}

#[tauri::command]
async fn read_project(app: AppHandle, name: String) -> Result<serde_json::Value, String> {
    library::read_project(&root(&app)?, &name)
}

#[tauri::command]
async fn save_json(
    app: AppHandle,
    folder: String,
    name: String,
    data: serde_json::Value,
) -> Result<(), String> {
    library::save(&root(&app)?, &folder, &name, &data)
}

#[tauri::command]
async fn store_asset(
    app: AppHandle,
    project: String,
    name: String,
    base64: String,
) -> Result<String, String> {
    library::store(&root(&app)?, &project, &name, &library::decode(&base64)?)
}

#[tauri::command]
async fn export_file(
    window: tauri::WebviewWindow,
    name: String,
    base64: String,
) -> Result<bool, String> {
    let name = Path::new(&name)
        .file_name()
        .ok_or("缺少导出文件名")?
        .to_string_lossy();
    let mut dialog = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_file_name(name.as_ref());
    if name.to_lowercase().ends_with(".gml") {
        dialog = dialog.add_filter("GameMaker Language", &["gml"]);
    }
    let Some(file) = dialog.save_file().await else {
        return Ok(false);
    };
    library::replace(file.path(), &library::decode(&base64)?)?;
    Ok(true)
}

#[tauri::command]
async fn export_package(
    window: tauri::WebviewWindow,
    name: String,
    files: std::collections::BTreeMap<String, String>,
) -> Result<bool, String> {
    let bytes = package::create(&name, files)?;
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_file_name(format!("{name}.yymps"))
        .add_filter("GameMaker Local Package", &["yymps"])
        .save_file()
        .await
    else {
        return Ok(false);
    };
    let mut path = file.path().to_path_buf();
    if path.extension().is_none() {
        path.set_extension("yymps");
    }
    library::replace(&path, &bytes)?;
    Ok(true)
}

#[tauri::command]
async fn open_library(app: AppHandle) -> Result<(), String> {
    let path = root(&app)?;
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    open_path(&path)
}

#[tauri::command]
async fn open_tutorial(app: AppHandle) -> Result<(), String> {
    let path = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("docs/tutorial.html");
    if !path.is_file() {
        return Err("找不到本地教程，请重新安装或完整解压便携包。".into());
    }
    open_path(&path)
}

fn open_path(path: &Path) -> Result<(), String> {
    let opener = if cfg!(windows) {
        "explorer.exe"
    } else if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    std::process::Command::new(opener)
        .arg(path)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            list_library,
            read_project,
            save_json,
            store_asset,
            export_file,
            export_package,
            open_library,
            open_tutorial
        ])
        .run(tauri::generate_context!())
        .expect("UTEU-Bullet Editor failed to start");
}
