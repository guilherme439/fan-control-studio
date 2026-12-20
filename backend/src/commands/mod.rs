//! The commands the interface calls. Each one finds what it needs in the
//! app's state and runs its work off the thread that draws the window.

pub mod configs;
pub mod fan_control;
pub mod system;

use std::path::PathBuf;

use tauri::{AppHandle, Manager};

use crate::AppState;
use crate::error::{Error, Result};
use crate::fan_control::install::Installation;

/// Runs blocking work (files, processes) off the thread that draws the
/// window.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| Error::msg(format!("Background task failed: {error}")))?
}

fn installation(state: &AppState) -> Result<Installation> {
    state.installation.lock().unwrap().clone().ok_or(Error::FanControlNotFound)
}

fn backup_dir(app: &AppHandle) -> Result<PathBuf> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("backups"))
        .map_err(|error| Error::msg(format!("Could not find a folder for backups: {error}")))
}
