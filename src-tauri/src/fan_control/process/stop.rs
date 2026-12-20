use std::process::Command;
use std::time::{Duration, Instant};

use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

use super::RunningInstance;
use crate::error::{Error, Result};
use crate::fan_control::install::{FLATPAK_ID, InstallKind, Installation};

/// Stops `instances`, waiting until they are gone. It needs fan-control's
/// rights.
///
/// On Windows, fan-control's hardware helper hands every fan back to the
/// motherboard when fan-control disconnects from it. On Linux fan-control
/// installs no signal handler, so the fans it drove stay at their last speed
/// until the next instance takes over.
pub fn stop(install: &Installation, instances: &[RunningInstance]) -> Result<()> {
    if instances.is_empty() {
        return Ok(());
    }
    let pids: Vec<Pid> = instances.iter().map(|instance| Pid::from_u32(instance.pid)).collect();

    if install.kind == InstallKind::Flatpak {
        let _ = Command::new("flatpak").args(["kill", FLATPAK_ID]).status();
        if wait_until_gone(&pids, Duration::from_secs(5)) {
            return Ok(());
        }
    }

    let mut system =
        System::new().map_err(|error| Error::msg(format!("Could not list running programs: {error:?}")))?;
    system.refresh_processes_specifics(ProcessesToUpdate::Some(&pids), true, ProcessRefreshKind::nothing());

    #[cfg(unix)]
    {
        for pid in &pids {
            if let Some(process) = system.process(*pid) {
                process.kill_with(sysinfo::Signal::Term);
            }
        }
        if wait_until_gone(&pids, Duration::from_secs(3)) {
            return Ok(());
        }
    }

    let mut refused = false;
    for pid in &pids {
        if let Some(process) = system.process(*pid) {
            refused |= !process.kill();
        }
    }

    if wait_until_gone(&pids, Duration::from_secs(5)) {
        Ok(())
    } else if refused {
        Err(Error::msg("The system did not let Fan Control Studio stop fan-control"))
    } else {
        Err(Error::msg("fan-control did not stop"))
    }
}

/// Whether every one of `pids` exits within `timeout`.
pub(super) fn wait_until_gone(pids: &[Pid], timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    let Ok(mut system) = System::new() else {
        return false;
    };
    loop {
        system.refresh_processes_specifics(ProcessesToUpdate::Some(pids), true, ProcessRefreshKind::nothing());
        if pids.iter().all(|pid| system.process(*pid).is_none()) {
            return true;
        }
        if Instant::now() >= deadline {
            return false;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}
