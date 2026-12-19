//! Fan Control Studio: a graphical editor for fan-control's configurations.
//!
//! This side does what a web page cannot: read and write fan-control's files,
//! and run fan-control. Everything about fans and temperatures is
//! fan-control's; everything about how it looks is the interface's.

mod apply;
mod config;
// Public only for the tests in tests/, which start a real helper.
#[doc(hidden)]
pub mod elevation;
#[doc(hidden)]
pub mod error;
mod hardware;
#[cfg(windows)]
#[doc(hidden)]
pub mod helper;
mod install;
#[doc(hidden)]
pub mod privileged;
mod process;
mod settings;
mod store;

use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::sync::Arc;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewWindow};

use crate::config::Config;
use crate::error::{Error, Result};
use crate::install::Installation;
use crate::privileged::Request;

struct AppState {
    installations: Mutex<Vec<Installation>>,
    runner: Runner,
}

/// Where the work that needs fan-control's rights runs.
#[derive(Clone)]
enum Runner {
    /// In this process, which has them: on Linux, on a standard Windows
    /// account (whose fan-control runs with the same rights), or when this
    /// program was started as administrator.
    Here,
    /// In the administrator helper: an administrator's account on Windows.
    #[cfg(windows)]
    Helper(Arc<helper::Helper>),
}

impl Runner {
    fn for_this_process() -> Self {
        #[cfg(windows)]
        if elevation::rights() == elevation::Rights::Limited {
            return Runner::Helper(Arc::new(helper::Helper::default()));
        }
        Runner::Here
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Environment {
    os: &'static str,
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
    blocking(move || rename_configuration(&install.config_dir, &from, &to)).await
}

fn rename_configuration(config_dir: &Path, from: &str, to: &str) -> Result<()> {
    store::rename(config_dir, from, to)?;
    if settings::read(config_dir)?.current_config.as_deref() == Some(from) {
        settings::set_current_config(config_dir, Some(to))?;
    }
    Ok(())
}

#[tauri::command]
async fn apply_config(window: WebviewWindow, state: State<'_, AppState>, install_id: String, name: String, start: bool) -> Result<apply::ApplyOutcome> {
    let request = Request::Apply { install: install_id, config: name, start };
    let privileged = Privileged::new(&state, &window);
    let outcome = blocking(move || privileged.run(request)).await?;
    serde_json::from_value(outcome).map_err(|e| Error::msg(format!("Could not read the result of applying: {e}")))
}

#[tauri::command]
async fn start_fan_control(window: WebviewWindow, state: State<'_, AppState>, install_id: String) -> Result<()> {
    let privileged = Privileged::new(&state, &window);
    blocking(move || privileged.run(Request::Start { install: install_id }).map(|_| ())).await
}

/// Has fan-control list the hardware again, and reads the new list. This
/// runs beside a fan-control that is already running without disturbing it:
/// `--write-hardware` lists and exits before fan-control takes its
/// single-instance lock.
#[tauri::command]
async fn refresh_hardware(window: WebviewWindow, state: State<'_, AppState>, install_id: String) -> Result<hardware::HardwareList> {
    let install = find_install(&state, &install_id)?;
    let privileged = Privileged::new(&state, &window);
    blocking(move || hardware_list(&install, &privileged)).await
}

/// [`refresh_hardware`], as the window opens. Returns nothing when
/// fan-control's program was not found, or when listing would need a
/// permission prompt because the one at launch was declined.
#[tauri::command]
async fn refresh_hardware_at_launch(
    window: WebviewWindow,
    state: State<'_, AppState>,
    install_id: String,
) -> Result<Option<hardware::HardwareList>> {
    let install = find_install(&state, &install_id)?;
    if install.launch.is_none() {
        return Ok(None);
    }
    let privileged = Privileged::new(&state, &window);
    blocking(move || {
        if !privileged.is_ready() {
            return Ok(None);
        }
        hardware_list(&install, &privileged).map(Some)
    })
    .await
}

fn hardware_list(install: &Installation, privileged: &Privileged) -> Result<hardware::HardwareList> {
    hardware::refresh_with(&install.config_dir, || {
        privileged.run(Request::WriteHardware { install: install.id.clone() }).map(|_| ())
    })
}

/// Work that needs fan-control's rights, with what it needs to run off the
/// window's thread.
struct Privileged {
    installations: Vec<Installation>,
    runner: Runner,
    /// The window a permission prompt belongs to.
    #[cfg_attr(not(windows), allow(dead_code))]
    owner: Option<isize>,
}

impl Privileged {
    fn new(state: &AppState, window: &WebviewWindow) -> Self {
        Privileged {
            installations: state.installations.lock().unwrap().clone(),
            runner: state.runner.clone(),
            owner: owner_window(window),
        }
    }

    fn run(&self, request: Request) -> Result<serde_json::Value> {
        match &self.runner {
            Runner::Here => privileged::perform(&request, |id| privileged::find_in(&self.installations, id), &privileged::System),
            #[cfg(windows)]
            Runner::Helper(helper) => helper.run(&request, self.owner),
        }
    }

    /// Whether work can run without a permission prompt. Waits for a prompt
    /// already showing, such as the one at launch.
    fn is_ready(&self) -> bool {
        match &self.runner {
            Runner::Here => true,
            #[cfg(windows)]
            Runner::Helper(helper) => helper.is_running(),
        }
    }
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
    if !is_web_address(&url) {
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

/// Whether `url` is safe to hand to the system's opener: a secure web
/// address, not a file, a program or another scheme's handler, and nothing
/// that could split into a second argument.
fn is_web_address(url: &str) -> bool {
    url.starts_with("https://") && !url.chars().any(|c| c.is_whitespace() || c == '"')
}

fn find_install(state: &AppState, id: &str) -> Result<Installation> {
    privileged::find_in(&state.installations.lock().unwrap(), id)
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

/// Starts the administrator helper as the window opens, so its one
/// permission prompt comes now rather than in the middle of an action. Only
/// where there is a helper to start and a fan-control for it to run. If the
/// prompt is declined, the first action that needs the helper asks again.
fn start_helper_at_launch(app: &AppHandle) {
    #[cfg(windows)]
    {
        let state = app.state::<AppState>();
        let Runner::Helper(helper) = &state.runner else {
            return;
        };
        if !state.installations.lock().unwrap().iter().any(|i| i.launch.is_some()) {
            return;
        }
        let helper = helper.clone();
        let owner = app.get_webview_window("main").and_then(|w| owner_window(&w));
        std::thread::spawn(move || {
            if let Err(e) = helper.start(owner) {
                log::warn!("The administrator helper did not start: {e}");
            }
        });
    }
    #[cfg(not(windows))]
    let _ = app;
}

/// Runs blocking work (files, processes) off the thread that draws the
/// window.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| Error::msg(format!("Background task failed: {e}")))?
}

/// Runs this process as the administrator helper if it was started as one
/// (on Windows), and returns the code to exit with.
pub fn run_helper_if_asked() -> Option<i32> {
    #[cfg(windows)]
    {
        helper::run_if_asked()
    }
    #[cfg(not(windows))]
    {
        None
    }
}

pub fn run() {
    tauri::Builder::default()
        .manage(AppState {
            installations: Mutex::new(install::detect()),
            runner: Runner::for_this_process(),
        })
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
            }
            start_helper_at_launch(app.handle());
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
            refresh_hardware_at_launch,
            create_cache_dir,
            clear_cached_config,
            open_folder,
            open_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Fan Control Studio");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_only_secure_web_addresses() {
        for ok in ["https://github.com/wiiznokes/fan-control", "https://github.com/wiiznokes/fan-control#installation?x=1&y=2"] {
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

    fn settings_naming(dir: &Path, current: &str) {
        std::fs::write(dir.join("settings.toml"), format!("theme = \"Dark\"\ncurrent_config = \"{current}\"\n")).unwrap();
    }

    #[test]
    fn renaming_the_configuration_in_use_keeps_fan_control_on_it() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("quiet.toml"), "").unwrap();
        settings_naming(dir.path(), "quiet");

        rename_configuration(dir.path(), "quiet", "night").unwrap();

        assert!(dir.path().join("night.toml").is_file());
        assert_eq!(settings::read(dir.path()).unwrap().current_config.as_deref(), Some("night"));
    }

    #[test]
    fn renaming_another_configuration_leaves_fan_controls_choice_alone() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("quiet.toml"), "").unwrap();
        std::fs::write(dir.path().join("loud.toml"), "").unwrap();
        settings_naming(dir.path(), "quiet");
        let before = std::fs::read_to_string(dir.path().join("settings.toml")).unwrap();

        rename_configuration(dir.path(), "loud", "gaming").unwrap();
        assert_eq!(std::fs::read_to_string(dir.path().join("settings.toml")).unwrap(), before);

        // A rename that fails leaves the settings pointing where they did.
        assert!(rename_configuration(dir.path(), "quiet", "gaming").is_err());
        assert_eq!(settings::read(dir.path()).unwrap().current_config.as_deref(), Some("quiet"));
        assert!(dir.path().join("quiet.toml").is_file());
    }
}
