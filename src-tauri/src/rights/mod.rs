//! Running the work that needs fan-control's rights: starting it, stopping
//! it, and asking it for the hardware list.
//!
//! On an administrator's account on Windows, fan-control runs as
//! administrator and this editor does not, so the work goes to the
//! administrator helper. Everywhere else it runs in this process.

pub mod elevation;
#[cfg(windows)]
pub mod helper;
pub mod request;

#[cfg(windows)]
use std::sync::Arc;

use serde_json::Value;
#[cfg(windows)]
use tauri::Manager;
use tauri::{AppHandle, WebviewWindow};

use crate::AppState;
use crate::error::Result;
use crate::fan_control::install::Installation;
use request::{Request, System, perform};

/// Where the work that needs fan-control's rights runs.
#[derive(Clone)]
pub(crate) enum Runner {
    /// In this process, which has them: on Linux, on a standard Windows
    /// account (whose fan-control runs with the same rights), or when this
    /// program was started as administrator.
    Here,
    /// In the administrator helper: an administrator's account on Windows.
    #[cfg(windows)]
    Helper(Arc<helper::Helper>),
}

impl Runner {
    pub(crate) fn for_this_process() -> Self {
        #[cfg(windows)]
        if elevation::rights() == elevation::Rights::Limited {
            return Runner::Helper(Arc::new(helper::Helper::default()));
        }
        Runner::Here
    }
}

/// Work that needs fan-control's rights, with what it needs to run off the
/// window's thread.
pub(crate) struct Privileged {
    installation: Option<Installation>,
    runner: Runner,
    /// The window a permission prompt belongs to.
    #[cfg_attr(not(windows), allow(dead_code))]
    owner: Option<isize>,
}

impl Privileged {
    pub(crate) fn new(state: &AppState, window: &WebviewWindow) -> Self {
        Privileged {
            installation: state.installation.lock().unwrap().clone(),
            runner: state.runner.clone(),
            owner: owner_window(window),
        }
    }

    pub(crate) fn run(&self, request: Request) -> Result<Value> {
        match &self.runner {
            Runner::Here => perform(&request, || self.installation.clone(), &System),
            #[cfg(windows)]
            Runner::Helper(helper) => helper.run(&request, self.owner),
        }
    }

    /// Whether work can run without a permission prompt. Waits for a prompt
    /// already showing, such as the one at launch.
    pub(crate) fn is_ready(&self) -> bool {
        match &self.runner {
            Runner::Here => true,
            #[cfg(windows)]
            Runner::Helper(helper) => helper.is_running(),
        }
    }
}

/// Starts the administrator helper as the window opens, so its one
/// permission prompt comes before any action needs it. Only where there is a
/// helper to start and a fan-control for it to run. If the prompt is
/// declined, the first action that needs the helper asks again.
pub(crate) fn start_helper_at_launch(app: &AppHandle) {
    #[cfg(windows)]
    {
        let state = app.state::<AppState>();
        let Runner::Helper(helper) = &state.runner else {
            return;
        };
        if state.installation.lock().unwrap().is_none() {
            return;
        }
        let helper = helper.clone();
        let owner = app.get_webview_window("main").and_then(|window| owner_window(&window));
        std::thread::spawn(move || {
            if let Err(error) = helper.start(owner) {
                log::warn!("The administrator helper did not start: {error}");
            }
        });
    }
    #[cfg(not(windows))]
    let _ = app;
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
