//! Where fan-control is installed, and where it keeps its files.
//!
//! fan-control finds its own folders with the `directories` crate, as
//! `ProjectDirs::from("io.github", "wiiznokes", "fan-control")`. Asking the same
//! crate the same question gives the same answer, so the folders here are the
//! ones fan-control reads, on every platform:
//!
//! | | configuration | cache |
//! |---|---|---|
//! | Windows | `%APPDATA%\wiiznokes\fan-control\config` | `%LOCALAPPDATA%\wiiznokes\fan-control\cache` |
//! | Linux | `~/.config/fan-control` | `~/.cache/fan-control` |
//! | Flatpak | `~/.var/app/<id>/config/fan-control` | `~/.var/app/<id>/cache/fan-control` |

#[cfg(target_os = "linux")]
use std::path::Path;
use std::path::PathBuf;

use serde::Serialize;

use crate::fan_control::process::{self, RunningInstance};

pub const FLATPAK_ID: &str = "io.github.wiiznokes.fan-control";
const QUALIFIER: &str = "io.github";
const ORG: &str = "wiiznokes";
const APP: &str = "fan-control";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub enum InstallKind {
    /// The Windows installer from fan-control's releases, or winget.
    Windows,
    /// A Linux build on the `PATH` (a distribution package, AUR, or self-built).
    Native,
    /// The Flatpak from Flathub.
    Flatpak,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Installation {
    pub kind: InstallKind,
    /// The command that starts fan-control.
    #[serde(skip)]
    pub launch: Launch,
    pub config_dir: PathBuf,
    pub cache_dir: PathBuf,
}

/// A program and its arguments.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Launch {
    pub program: String,
    pub args: Vec<String>,
}

impl Launch {
    pub fn program(program: impl Into<String>) -> Self {
        Launch { program: program.into(), args: Vec::new() }
    }
}

impl Installation {

    /// fan-control's cached copy of a configuration it had not saved when it
    /// last closed. At startup it is loaded in place of the saved file.
    pub fn cached_config(&self) -> PathBuf {
        self.cache_dir.join("cached_config.toml")
    }
}

/// The fan-control this editor works with: the one running, or else the one
/// installed.
pub fn detect() -> Option<Installation> {
    running(&process::find_running()).or_else(installed)
}

/// The installation the first running fan-control was started from. Nothing
/// when its program cannot be read, as Windows hides an administrator
/// process's from a program that is not one.
fn running(instances: &[RunningInstance]) -> Option<Installation> {
    let instance = instances.first()?;
    let program = instance.exe.clone().or_else(|| instance.cmd.first().cloned())?;
    from_program(PathBuf::from(program))
}

#[cfg(target_os = "linux")]
fn from_program(program: PathBuf) -> Option<Installation> {
    // Inside the Flatpak's sandbox, fan-control is /app/bin/fan-control.
    if program.starts_with("/app") {
        return flatpak();
    }
    native(program)
}

#[cfg(windows)]
fn from_program(program: PathBuf) -> Option<Installation> {
    windows(program)
}

/// A `fan-control` on the `PATH`, else the Flatpak.
#[cfg(target_os = "linux")]
fn installed() -> Option<Installation> {
    find_on_path("fan-control").and_then(native).or_else(flatpak)
}

/// fan-control from its Windows installer.
#[cfg(windows)]
fn installed() -> Option<Installation> {
    windows(windows_executable()?)
}

#[cfg(target_os = "linux")]
fn native(exe: PathBuf) -> Option<Installation> {
    let dirs = project_dirs()?;
    Some(Installation {
        kind: InstallKind::Native,
        launch: Launch::program(exe.to_string_lossy()),
        config_dir: dirs.config_dir().to_path_buf(),
        cache_dir: dirs.cache_dir().to_path_buf(),
    })
}

#[cfg(target_os = "linux")]
fn flatpak() -> Option<Installation> {
    let home = PathBuf::from(std::env::var_os("HOME")?);
    if !flatpak_app_dirs(&home).iter().any(|d| d.is_dir()) {
        return None;
    }
    let base = home.join(".var/app").join(FLATPAK_ID);
    Some(Installation {
        kind: InstallKind::Flatpak,
        launch: flatpak_launch(),
        config_dir: base.join("config/fan-control"),
        cache_dir: base.join("cache/fan-control"),
    })
}

/// `flatpak run`, which starts the Flatpak from outside its sandbox.
pub fn flatpak_launch() -> Launch {
    Launch {
        program: "flatpak".to_string(),
        args: vec!["run".to_string(), FLATPAK_ID.to_string()],
    }
}

#[cfg(windows)]
fn windows(exe: PathBuf) -> Option<Installation> {
    let dirs = project_dirs()?;
    Some(Installation {
        kind: InstallKind::Windows,
        launch: Launch::program(exe.to_string_lossy()),
        config_dir: dirs.config_dir().to_path_buf(),
        cache_dir: dirs.cache_dir().to_path_buf(),
    })
}

fn project_dirs() -> Option<directories::ProjectDirs> {
    directories::ProjectDirs::from(QUALIFIER, ORG, APP)
}

/// fan-control's installer registers itself under the uninstall keys, with
/// its folder; winget runs the same installer.
#[cfg(windows)]
fn windows_executable() -> Option<PathBuf> {
    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};

    const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
    const UNINSTALL_WOW: &str = r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall";

    for (root, path) in [
        (HKEY_CURRENT_USER, UNINSTALL),
        (HKEY_LOCAL_MACHINE, UNINSTALL),
        (HKEY_LOCAL_MACHINE, UNINSTALL_WOW),
    ] {
        let Ok(key) = RegKey::predef(root).open_subkey(path) else {
            continue;
        };
        for name in key.enum_keys().flatten() {
            let Ok(entry) = key.open_subkey(&name) else {
                continue;
            };
            let display: String = entry.get_value("DisplayName").unwrap_or_default();
            if display.trim() != "fan-control" {
                continue;
            }
            let location: String = entry.get_value("InstallLocation").unwrap_or_default();
            let exe = PathBuf::from(location.trim().trim_matches('"')).join("fan-control.exe");
            if exe.is_file() {
                return Some(exe);
            }
        }
    }

    // The installer's default folder, then the PATH.
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        let exe = PathBuf::from(local).join("fan-control").join("fan-control.exe");
        if exe.is_file() {
            return Some(exe);
        }
    }
    find_on_path("fan-control.exe")
}

fn find_on_path(program: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|dir| dir.join(program))
        .find(|candidate| candidate.is_file())
}

#[cfg(target_os = "linux")]
fn flatpak_app_dirs(home: &Path) -> [PathBuf; 2] {
    [
        home.join(".local/share/flatpak/app").join(FLATPAK_ID),
        PathBuf::from("/var/lib/flatpak/app").join(FLATPAK_ID),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_same_folders_as_fan_control() {
        let dirs = project_dirs().expect("a home folder");
        let config = dirs.config_dir().to_string_lossy().replace('\\', "/");
        #[cfg(windows)]
        assert!(config.ends_with("wiiznokes/fan-control/config"), "{config}");
        #[cfg(target_os = "linux")]
        assert!(config.ends_with("/fan-control"), "{config}");
    }

    #[test]
    fn describes_an_installation_the_way_the_interface_and_apply_rely_on() {
        let root = tempfile::tempdir().unwrap();
        let cache = root.path().join("cache");
        let installation = Installation {
            kind: InstallKind::Flatpak,
            launch: flatpak_launch(),
            config_dir: root.path().join("config"),
            cache_dir: cache.clone(),
        };

        // The file fan-control 26.01 loads in place of the saved configuration.
        assert_eq!(installation.cached_config(), cache.join("cached_config.toml"));

        let json = serde_json::to_value(&installation).unwrap();
        assert_eq!(json["kind"], "flatpak");
        assert!(json.get("configDir").is_some() && json.get("cacheDir").is_some(), "{json}");
        assert!(json.get("launch").is_none(), "{json}");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn works_with_the_program_a_running_fan_control_was_started_from() {
        let instance = |exe: Option<&str>, cmd: &[&str]| RunningInstance {
            pid: 1,
            cmd: cmd.iter().map(|a| a.to_string()).collect(),
            exe: exe.map(str::to_string),
            service: None,
        };

        let found = running(&[instance(Some("/opt/fan-control/fan-control"), &["./fan-control", "--cli"])]).unwrap();
        assert_eq!(found.kind, InstallKind::Native);
        assert_eq!(found.launch, Launch::program("/opt/fan-control/fan-control"));

        // Without the program file, the command line names it.
        let found = running(&[instance(None, &["/usr/bin/fan-control"])]).unwrap();
        assert_eq!(found.launch, Launch::program("/usr/bin/fan-control"));

        assert!(running(&[]).is_none());
        assert!(running(&[instance(None, &[])]).is_none());
    }
}
