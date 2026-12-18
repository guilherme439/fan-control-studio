//! Making fan-control use a configuration.
//!
//! fan-control decides what to load when it starts: the configuration named
//! in its settings, unless its cache holds a copy of one it had not saved
//! when it last closed, which then wins. So the steps, in this order:
//!
//! 1. Stop the running fan-control. Stopping it rather than asking it to quit
//!    matters: on a clean exit it writes its in-memory configuration to the
//!    cache if that differs from the file, which after an edit here it does,
//!    and the edit would be ignored at the next start.
//! 2. Name the configuration in its settings.
//! 3. Delete the cached copy.
//! 4. Start it again, the way it was running.

use serde::Serialize;

use crate::error::{Error, Result};
use crate::install::Installation;
use crate::{process, settings};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyOutcome {
    /// Whether fan-control was running when asked.
    pub was_running: bool,
    /// Whether fan-control is now running the configuration.
    pub started: bool,
}

/// Makes `name` the configuration fan-control uses.
///
/// A fan-control that was running is restarted with it. One that was not is
/// started only with `start`; otherwise it loads `name` whenever it next
/// starts.
pub fn apply(install: &Installation, name: &str, start: bool, owner: Option<isize>) -> Result<ApplyOutcome> {
    crate::store::validate_name(name)?;
    let running = process::find_running();
    let (services, plain): (Vec<_>, Vec<_>) = running.iter().cloned().partition(|r| r.service.is_some());

    process::stop(install, &plain, owner)?;

    settings::set_current_config(&install.config_dir, Some(name))?;
    clear_cache(install)?;

    let mut started = false;
    for unit in services.iter().filter_map(|r| r.service.as_ref()) {
        process::restart_service(unit)?;
        started = true;
    }
    if !plain.is_empty() || (services.is_empty() && start) {
        let command = process::launch_command(install, plain.first(), name)
            .ok_or_else(|| Error::msg("The configuration is set, but fan-control was not found, so it could not be started"))?;
        process::spawn_detached(&command, owner)?;
        started = true;
    }
    Ok(ApplyOutcome {
        was_running: !running.is_empty(),
        started,
    })
}

/// Deletes fan-control's cached configuration, so the saved file is what it
/// loads.
pub fn clear_cache(install: &Installation) -> Result<()> {
    let path = install.cached_config();
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(Error::io(format!("Could not delete fan-control's cached configuration {}", path.display()), e)),
    }
}
