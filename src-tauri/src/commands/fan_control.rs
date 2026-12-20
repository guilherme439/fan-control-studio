//! Finding fan-control, reading its state, and the work that runs it.

use std::path::Path;

use serde::Serialize;
use tauri::{AppHandle, State, WebviewWindow};

use super::{blocking, installation};
use crate::AppState;
use crate::error::{Error, Result};
use crate::fan_control::apply::{self, ApplyOutcome};
use crate::fan_control::configs::{self, ConfigEntry};
use crate::fan_control::hardware::{self, HardwareList};
use crate::fan_control::install::{self, Installation};
use crate::fan_control::process;
use crate::fan_control::settings::{self, Settings};
use crate::rights::Privileged;
use crate::rights::request::Request;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Environment {
    os: &'static str,
    app_version: String,
    installation: Option<Installation>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FanControlState {
    settings: Settings,
    configs: Vec<ConfigEntry>,
    hardware: Option<HardwareList>,
    hardware_error: Option<String>,
    running: bool,
    /// fan-control 26.01 on Windows crashes at startup without its cache
    /// folder, and does not create it.
    cache_dir_exists: bool,
    /// fan-control will load its cached copy instead of the saved file.
    has_cached_config: bool,
}

/// The fan-control this editor works with, looked for again with `refresh`.
#[tauri::command]
pub async fn get_environment(app: AppHandle, state: State<'_, AppState>, refresh: bool) -> Result<Environment> {
    let installation = if refresh {
        let found = blocking(|| Ok(install::detect())).await?;
        *state.installation.lock().unwrap() = found.clone();
        found
    } else {
        state.installation.lock().unwrap().clone()
    };
    Ok(Environment {
        os: std::env::consts::OS,
        app_version: app.package_info().version.to_string(),
        installation,
    })
}

#[tauri::command]
pub async fn get_fan_control_state(state: State<'_, AppState>) -> Result<FanControlState> {
    let install = installation(&state)?;
    blocking(move || {
        let (hardware, hardware_error) = match hardware::read(&install.config_dir) {
            Ok(list) => (list, None),
            Err(error) => (None, Some(error.to_string())),
        };
        Ok(FanControlState {
            settings: settings::read(&install.config_dir)?,
            configs: configs::list(&install.config_dir)?,
            hardware,
            hardware_error,
            running: !process::find_running().is_empty(),
            cache_dir_exists: install.cache_dir.is_dir(),
            has_cached_config: install.cached_config().is_file(),
        })
    })
    .await
}

#[tauri::command]
pub async fn apply_config(
    window: WebviewWindow,
    state: State<'_, AppState>,
    name: String,
    start: bool,
) -> Result<ApplyOutcome> {
    let privileged = Privileged::new(&state, &window);
    let outcome = blocking(move || privileged.run(Request::Apply { config: name, start })).await?;
    serde_json::from_value(outcome)
        .map_err(|error| Error::msg(format!("Could not read the result of applying: {error}")))
}

#[tauri::command]
pub async fn start_fan_control(window: WebviewWindow, state: State<'_, AppState>) -> Result<()> {
    let privileged = Privileged::new(&state, &window);
    blocking(move || privileged.run(Request::Start).map(|_| ())).await
}

/// Has fan-control list the hardware again, and reads the new list. This
/// runs beside a fan-control that is already running without disturbing it:
/// `--write-hardware` lists and exits before fan-control takes its
/// single-instance lock.
#[tauri::command]
pub async fn refresh_hardware(window: WebviewWindow, state: State<'_, AppState>) -> Result<HardwareList> {
    let install = installation(&state)?;
    let privileged = Privileged::new(&state, &window);
    blocking(move || hardware_list(&install.config_dir, &privileged)).await
}

/// [`refresh_hardware`], as the window opens. Returns nothing when listing
/// would need a permission prompt because the one at launch was declined.
#[tauri::command]
pub async fn refresh_hardware_at_launch(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Option<HardwareList>> {
    let install = installation(&state)?;
    let privileged = Privileged::new(&state, &window);
    blocking(move || {
        if !privileged.is_ready() {
            return Ok(None);
        }
        hardware_list(&install.config_dir, &privileged).map(Some)
    })
    .await
}

fn hardware_list(config_dir: &Path, privileged: &Privileged) -> Result<HardwareList> {
    hardware::refresh_with(config_dir, || privileged.run(Request::WriteHardware).map(|_| ()))
}

#[tauri::command]
pub async fn create_cache_dir(state: State<'_, AppState>) -> Result<()> {
    let install = installation(&state)?;
    let cache_dir = &install.cache_dir;
    std::fs::create_dir_all(cache_dir)
        .map_err(|error| Error::io(format!("Could not create {}", cache_dir.display()), error))
}

#[tauri::command]
pub async fn clear_cached_config(state: State<'_, AppState>) -> Result<()> {
    let install = installation(&state)?;
    apply::clear_cached_config(&install)
}
