//! Fan Control Studio: a graphical editor for fan-control's configurations.
//!
//! This side does what a web page cannot: read and write fan-control's files,
//! and run fan-control. Everything about fans and temperatures is
//! fan-control's; everything about how it looks is the interface's.

mod apply;
mod config;
mod elevation;
mod error;
mod hardware;
mod install;
mod process;
mod settings;
mod store;

use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewWindow};

use crate::config::Config;
use crate::error::{Error, Result};
use crate::install::Installation;

struct AppState {
    installations: Mutex<Vec<Installation>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Environment {
    os: &'static str,
    /// Whether actions run without a permission prompt.
    elevated: bool,
    app_version: String,
    tested_version: &'static str,
    installations: Vec<Installation>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InstallState {
    settings: settings::Settings,
    configs: Vec<store::ConfigEntry>,
    hardware: Option<hardware::HardwareList>,
    hardware_error: Option<String>,
    running: Vec<process::RunningInstance>,
    /// fan-control 26.01 on Windows crashes at startup without its cache
    /// folder, and does not create it.
    cache_dir_exists: bool,
    /// fan-control will load its cached copy instead of the saved file.
    has_cached_config: bool,
    version_tested: Option<bool>,
}

#[tauri::command]
async fn get_environment(app: AppHandle, state: State<'_, AppState>, refresh: bool) -> Result<Environment> {
    let installations = if refresh {
        let found = blocking(|| Ok(install::detect())).await?;
        *state.installations.lock().unwrap() = found.clone();
        found
    } else {
        state.installations.lock().unwrap().clone()
    };
    Ok(Environment {
        os: std::env::consts::OS,
        elevated: elevation::is_elevated(),
        app_version: app.package_info().version.to_string(),
        tested_version: install::TESTED_VERSION,
        installations,
    })
}

#[tauri::command]
async fn get_install_state(state: State<'_, AppState>, install_id: String) -> Result<InstallState> {
    let install = find_install(&state, &install_id)?;
    blocking(move || {
        let (hardware, hardware_error) = match hardware::read(&install.config_dir) {
            Ok(list) => (list, None),
            Err(e) => (None, Some(e.to_string())),
        };
        Ok(InstallState {
            settings: settings::read(&install.config_dir)?,
            configs: store::list(&install.config_dir)?,
            hardware,
            hardware_error,
            running: process::find_running(),
            cache_dir_exists: install.cache_dir.is_dir(),
            has_cached_config: install.cached_config().is_file(),
            version_tested: install.version.as_deref().map(install::is_tested_version),
        })
    })
    .await
}

#[tauri::command]
async fn read_config(state: State<'_, AppState>, install_id: String, name: String) -> Result<store::LoadedConfig> {
    let install = find_install(&state, &install_id)?;
    blocking(move || store::read(&install.config_dir, &name)).await
}

/// Saves over an existing configuration. `revision` is the one it was read
/// with; without `overwrite`, a file changed since then is not replaced.
#[tauri::command]
async fn save_config(
    app: AppHandle,
    state: State<'_, AppState>,
    install_id: String,
    name: String,
    config: Config,
    revision: Option<String>,
    overwrite: bool,
) -> Result<String> {
    let install = find_install(&state, &install_id)?;
    let backups = backup_dir(&app)?;
    blocking(move || {
        let expect = match (&revision, overwrite) {
            (Some(rev), false) => store::Expect::Revision(rev),
            _ => store::Expect::Any,
        };
        store::write(&install.config_dir, &backups, &name, &config, expect)
    })
    .await
}

#[tauri::command]
async fn create_config(app: AppHandle, state: State<'_, AppState>, install_id: String, name: String, config: Config) -> Result<String> {
    let install = find_install(&state, &install_id)?;
    let backups = backup_dir(&app)?;
    blocking(move || store::write(&install.config_dir, &backups, &name, &config, store::Expect::New)).await
}

#[tauri::command]
async fn delete_config(app: AppHandle, state: State<'_, AppState>, install_id: String, name: String) -> Result<()> {
    let install = find_install(&state, &install_id)?;
    let backups = backup_dir(&app)?;
    blocking(move || store::delete(&install.config_dir, &backups, &name)).await
}

/// Renames a configuration, and fan-control's choice of it with it.
#[tauri::command]
async fn rename_config(state: State<'_, AppState>, install_id: String, from: String, to: String) -> Result<()> {
    let install = find_install(&state, &install_id)?;
    blocking(move || {
        store::rename(&install.config_dir, &from, &to)?;
        if settings::read(&install.config_dir)?.current_config.as_deref() == Some(from.as_str()) {
            settings::set_current_config(&install.config_dir, Some(&to))?;
        }
        Ok(())
    })
    .await
}

#[tauri::command]
async fn apply_config(window: WebviewWindow, state: State<'_, AppState>, install_id: String, name: String, start: bool) -> Result<apply::ApplyOutcome> {
    let install = find_install(&state, &install_id)?;
    let owner = owner_window(&window);
    blocking(move || apply::apply(&install, &name, start, owner)).await
}

#[tauri::command]
async fn start_fan_control(window: WebviewWindow, state: State<'_, AppState>, install_id: String) -> Result<()> {
    let install = find_install(&state, &install_id)?;
    let owner = owner_window(&window);
    blocking(move || {
        let command = install.launch.clone().ok_or_else(|| Error::msg("fan-control was not found"))?;
        process::spawn_detached(&command, owner)
    })
    .await
}

#[tauri::command]
async fn refresh_hardware(window: WebviewWindow, state: State<'_, AppState>, install_id: String) -> Result<hardware::HardwareList> {
    let install = find_install(&state, &install_id)?;
    let owner = owner_window(&window);
    blocking(move || hardware::refresh(&install, owner)).await
}

#[tauri::command]
async fn create_cache_dir(state: State<'_, AppState>, install_id: String) -> Result<()> {
    let install = find_install(&state, &install_id)?;
    std::fs::create_dir_all(&install.cache_dir).map_err(|e| Error::io(format!("Could not create {}", install.cache_dir.display()), e))
}

#[tauri::command]
async fn clear_cached_config(state: State<'_, AppState>, install_id: String) -> Result<()> {
    let install = find_install(&state, &install_id)?;
    apply::clear_cache(&install)
}

/// Opens fan-control's configuration folder, or this editor's backups, in
/// the file manager.
#[tauri::command]
async fn open_folder(app: AppHandle, state: State<'_, AppState>, install_id: String, which: String) -> Result<()> {
    let folder = match which.as_str() {
        "config" => find_install(&state, &install_id)?.config_dir,
        "backups" => backup_dir(&app)?,
        other => return Err(Error::msg(format!("Unknown folder {other}"))),
    };
    std::fs::create_dir_all(&folder).map_err(|e| Error::io(format!("Could not create {}", folder.display()), e))?;
    let opener = if cfg!(windows) { "explorer" } else { "xdg-open" };
    std::process::Command::new(opener)
        .arg(&folder)
        .spawn()
        .map(|_| ())
        .map_err(|e| Error::io(format!("Could not open {}", folder.display()), e))
}

/// Opens a web page in the browser: fan-control's, from the welcome screen.
#[tauri::command]
async fn open_url(url: String) -> Result<()> {
    if !url.starts_with("https://") || url.chars().any(|c| c.is_whitespace() || c == '"') {
        return Err(Error::msg("Only web addresses can be opened"));
    }
    #[cfg(windows)]
    let mut command = {
        let mut c = std::process::Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", &url]);
        c
    };
    #[cfg(not(windows))]
    let mut command = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&url);
        c
    };
    command.spawn().map(|_| ()).map_err(|e| Error::io("Could not open the browser", e))
}

fn find_install(state: &AppState, id: &str) -> Result<Installation> {
    state
        .installations
        .lock()
        .unwrap()
        .iter()
        .find(|i| i.id == id)
        .cloned()
        .ok_or_else(|| Error::msg(format!("No fan-control installation \"{id}\"")))
}

fn backup_dir(app: &AppHandle) -> Result<PathBuf> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("backups"))
        .map_err(|e| Error::msg(format!("Could not find a folder for backups: {e}")))
}

/// The window a permission prompt belongs to, so it opens in front of it.
fn owner_window(window: &WebviewWindow) -> Option<isize> {
    #[cfg(windows)]
    {
        window.hwnd().ok().map(|hwnd| hwnd.0 as isize)
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        None
    }
}

/// Runs blocking work (files, processes) off the thread that draws the
/// window.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| Error::msg(format!("Background task failed: {e}")))?
}

pub fn run() {
    tauri::Builder::default()
        .manage(AppState {
            installations: Mutex::new(install::detect()),
        })
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_environment,
            get_install_state,
            read_config,
            save_config,
            create_config,
            delete_config,
            rename_config,
            apply_config,
            start_fan_control,
            refresh_hardware,
            create_cache_dir,
            clear_cached_config,
            open_folder,
            open_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Fan Control Studio");
}
