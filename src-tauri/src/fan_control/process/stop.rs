use std::process::Command;
use std::time::{Duration, Instant};

use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

use super::RunningInstance;
use crate::error::{Error, Result};
use crate::fan_control::install::{FLATPAK_ID, InstallKind, Installation};

/// Stops `instances`, waiting until they are gone.
///
/// On Windows, fan-control's hardware helper hands every fan back to the
/// motherboard when fan-control disconnects from it. On Linux fan-control
/// installs no signal handler, so the fans it drove stay at their last speed
/// until the next instance takes over; [`restart`] starts it straight away.
///
/// It needs fan-control's rights: on Windows, the administrator helper's.
pub fn stop(install: &Installation, instances: &[RunningInstance]) -> Result<()> {
    if instances.is_empty() {
        return Ok(());
    }
    let pids: Vec<u32> = instances.iter().map(|r| r.pid).collect();

    if install.kind == InstallKind::Flatpak {
        let _ = Command::new("flatpak").args(["kill", FLATPAK_ID]).status();
        if wait_until_gone(&pids, Duration::from_secs(5)) {
            return Ok(());
        }
    }

    let mut system = System::new().map_err(|e| Error::msg(format!("Could not list running programs: {e:?}")))?;
    let sys_pids: Vec<Pid> = pids.iter().map(|p| Pid::from_u32(*p)).collect();
    system.refresh_processes_specifics(ProcessesToUpdate::Some(&sys_pids), true, ProcessRefreshKind::nothing());

    #[cfg(unix)]
    {
        for pid in &sys_pids {
            if let Some(p) = system.process(*pid) {
                p.kill_with(sysinfo::Signal::Term);
            }
        }
        if wait_until_gone(&pids, Duration::from_secs(3)) {
            return Ok(());
        }
    }

    let mut refused = false;
    for pid in &sys_pids {
        if let Some(p) = system.process(*pid) {
            refused |= !p.kill();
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

pub(super) fn wait_until_gone(pids: &[u32], timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    let sys_pids: Vec<Pid> = pids.iter().map(|p| Pid::from_u32(*p)).collect();
    let Ok(mut system) = System::new() else {
        return false;
    };
    loop {
        system.refresh_processes_specifics(ProcessesToUpdate::Some(&sys_pids), true, ProcessRefreshKind::nothing());
        if sys_pids.iter().all(|p| system.process(*p).is_none()) {
            return true;
        }
        if Instant::now() >= deadline {
            return false;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}
