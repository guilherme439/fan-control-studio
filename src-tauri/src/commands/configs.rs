//! Reading and writing fan-control's configuration files.

use tauri::{AppHandle, State};

use super::{backup_dir, blocking, installation};
use crate::AppState;
use crate::error::Result;
use crate::fan_control::config::Config;
use crate::fan_control::configs::{self, Expect, LoadedConfig};

#[tauri::command]
pub async fn read_config(state: State<'_, AppState>, name: String) -> Result<LoadedConfig> {
    let install = installation(&state)?;
    blocking(move || configs::read(&install.config_dir, &name)).await
}

/// Saves over an existing configuration. `revision` is the one it was read
/// with; without `overwrite`, a file changed since then is not replaced.
#[tauri::command]
pub async fn save_config(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    config: Config,
    revision: Option<String>,
    overwrite: bool,
) -> Result<String> {
    let install = installation(&state)?;
    let backups = backup_dir(&app)?;
    blocking(move || {
        let expect = match (&revision, overwrite) {
            (Some(revision), false) => Expect::Revision(revision),
            _ => Expect::Any,
        };
        configs::write(&install.config_dir, &backups, &name, &config, expect)
    })
    .await
}

#[tauri::command]
pub async fn create_config(app: AppHandle, state: State<'_, AppState>, name: String, config: Config) -> Result<String> {
    let install = installation(&state)?;
    let backups = backup_dir(&app)?;
    blocking(move || configs::write(&install.config_dir, &backups, &name, &config, Expect::New)).await
}

#[tauri::command]
pub async fn delete_config(app: AppHandle, state: State<'_, AppState>, name: String) -> Result<()> {
    let install = installation(&state)?;
    let backups = backup_dir(&app)?;
    blocking(move || configs::delete(&install.config_dir, &backups, &name)).await
}

#[tauri::command]
pub async fn rename_config(state: State<'_, AppState>, from: String, to: String) -> Result<()> {
    let install = installation(&state)?;
    blocking(move || configs::rename(&install.config_dir, &from, &to)).await
}
