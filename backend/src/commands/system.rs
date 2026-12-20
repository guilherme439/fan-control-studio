//! Opening folders and web pages with the system's own programs.

use std::process::Command;

use serde::Deserialize;
use tauri::{AppHandle, State};

use super::{backup_dir, installation};
use crate::AppState;
use crate::error::{Error, Result};

/// A folder the interface can open in the file manager.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Folder {
    /// fan-control's configuration folder.
    Config,
    /// This editor's backups.
    Backups,
}

#[tauri::command]
pub async fn open_folder(app: AppHandle, state: State<'_, AppState>, folder: Folder) -> Result<()> {
    let folder = match folder {
        Folder::Config => installation(&state)?.config_dir,
        Folder::Backups => backup_dir(&app)?,
    };
    std::fs::create_dir_all(&folder)
        .map_err(|error| Error::io(format!("Could not create {}", folder.display()), error))?;
    let opener = if cfg!(windows) { "explorer" } else { "xdg-open" };
    Command::new(opener)
        .arg(&folder)
        .spawn()
        .map(|_| ())
        .map_err(|error| Error::io(format!("Could not open {}", folder.display()), error))
}

/// Opens a web page in the browser.
#[tauri::command]
pub async fn open_url(url: String) -> Result<()> {
    if !is_web_address(&url) {
        return Err(Error::msg("Only web addresses can be opened"));
    }
    #[cfg(windows)]
    let mut command = {
        let mut command = Command::new("rundll32");
        command.args(["url.dll,FileProtocolHandler", &url]);
        command
    };
    #[cfg(not(windows))]
    let mut command = {
        let mut command = Command::new("xdg-open");
        command.arg(&url);
        command
    };
    command.spawn().map(|_| ()).map_err(|error| Error::io("Could not open the browser", error))
}

/// Whether `url` is safe to hand to the system's opener: a secure web
/// address, not a file, a program or another scheme's handler, and nothing
/// that could split into a second argument.
fn is_web_address(url: &str) -> bool {
    url.starts_with("https://") && !url.chars().any(|c| c.is_whitespace() || c == '"')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_only_secure_web_addresses() {
        for ok in [
            "https://github.com/wiiznokes/fan-control",
            "https://github.com/wiiznokes/fan-control#installation?x=1&y=2",
        ] {
            assert!(is_web_address(ok), "{ok}");
        }
        for bad in [
            "http://example.com",
            "file:///C:/Windows/System32/calc.exe",
            "C:\\Windows\\System32\\calc.exe",
            "javascript:alert(1)",
            "ms-settings:privacy",
            "https://example.com/ calc.exe",
            "https://example.com/\"--x",
            "https://example.com/\ncalc",
            " https://example.com",
        ] {
            assert!(!is_web_address(bad), "{bad:?}");
        }
    }
}
