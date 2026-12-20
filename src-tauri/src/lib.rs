//! Fan Control Studio: a graphical editor for fan-control's configurations.
//!
//! This side reads and writes fan-control's files and runs fan-control.
//! Everything about fans and temperatures is fan-control's; everything about
//! how it looks is the interface's.

mod backups;
mod commands;
#[doc(hidden)]
pub mod error;
mod fan_control;
mod files;
// Public only for the tests in tests/, which start a real helper.
#[doc(hidden)]
pub mod rights;

use std::sync::Mutex;

use crate::fan_control::install::{self, Installation};
use crate::rights::Runner;

struct AppState {
    /// The fan-control this editor works with, if one was found.
    installation: Mutex<Option<Installation>>,
    runner: Runner,
}

/// Runs this process as the administrator helper if it was started as one
/// (on Windows), and returns the code to exit with.
pub fn run_helper_if_asked() -> Option<i32> {
    #[cfg(windows)]
    {
        rights::helper::run_if_asked()
    }
    #[cfg(not(windows))]
    {
        None
    }
}

pub fn run() {
    tauri::Builder::default()
        .manage(AppState {
            installation: Mutex::new(install::detect()),
            runner: Runner::for_this_process(),
        })
        .setup(|app| {
            if cfg!(debug_assertions) {
                let log = tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build();
                app.handle().plugin(log)?;
            }
            rights::start_helper_at_launch(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::fan_control::get_environment,
            commands::fan_control::get_fan_control_state,
            commands::fan_control::apply_config,
            commands::fan_control::start_fan_control,
            commands::fan_control::refresh_hardware,
            commands::fan_control::refresh_hardware_at_launch,
            commands::fan_control::create_cache_dir,
            commands::fan_control::clear_cached_config,
            commands::configs::read_config,
            commands::configs::save_config,
            commands::configs::create_config,
            commands::configs::delete_config,
            commands::configs::rename_config,
            commands::system::open_folder,
            commands::system::open_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Fan Control Studio");
}
