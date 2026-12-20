use std::process::Command;

use crate::error::{Error, Result};

/// A systemd service. A fan-control a service runs is restarted through
/// systemd, which would otherwise start a second copy.
#[derive(Debug, Clone, PartialEq)]
pub struct ServiceUnit {
    pub name: String,
    /// A user service (`systemctl --user`), not a system one.
    pub user: bool,
}

/// Restarts a systemd service running fan-control.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn restart_service(unit: &ServiceUnit) -> Result<()> {
    let status = if unit.user {
        Command::new("systemctl").args(["--user", "restart", &unit.name]).status()
    } else {
        // A system service needs root; pkexec asks for it graphically.
        Command::new("pkexec").args(["systemctl", "restart", &unit.name]).status()
    }
    .map_err(|error| Error::io(format!("Could not restart {}", unit.name), error))?;
    if status.success() {
        Ok(())
    } else {
        Err(Error::msg(format!("Restarting {} failed ({status})", unit.name)))
    }
}

#[cfg(target_os = "linux")]
pub(super) fn service_of(pid: u32) -> Option<ServiceUnit> {
    let cgroup = std::fs::read_to_string(format!("/proc/{pid}/cgroup")).ok()?;
    parse_cgroup(&cgroup)
}

#[cfg(not(target_os = "linux"))]
pub(super) fn service_of(_pid: u32) -> Option<ServiceUnit> {
    None
}

/// The service a process runs in, from its `/proc/<pid>/cgroup`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn parse_cgroup(cgroup: &str) -> Option<ServiceUnit> {
    let path = cgroup.lines().find_map(|line| line.strip_prefix("0::"))?;
    let unit = path.rsplit('/').next()?;
    if !is_service_to_restart(unit) {
        return None;
    }
    Some(ServiceUnit {
        name: unit.to_string(),
        user: path.contains("/user@"),
    })
}

/// Desktop launchers put apps in units too (`app-…scope`, or `app-…@….service`
/// on KDE), `systemd-run` makes `run-…` ones, and `user@….service` is the
/// user's own systemd: none of them is a service to restart.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn is_service_to_restart(unit: &str) -> bool {
    let made_for_something_else = ["app-", "run-", "user@"].iter().any(|prefix| unit.starts_with(prefix));
    unit.ends_with(".service") && !made_for_something_else
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_services_but_not_launched_apps() {
        let user_service = "0::/user.slice/user-1000.slice/user@1000.service/app.slice/fan-control.service\n";
        assert_eq!(
            parse_cgroup(user_service),
            Some(ServiceUnit { name: "fan-control.service".into(), user: true })
        );
        let system_service = "0::/system.slice/fan-control.service\n";
        assert_eq!(
            parse_cgroup(system_service),
            Some(ServiceUnit { name: "fan-control.service".into(), user: false })
        );
        for launched in [
            "0::/user.slice/user-1000.slice/user@1000.service/app.slice/app-gnome-io.github.wiiznokes.fan\\x2dcontrol-4242.scope\n",
            "0::/user.slice/user-1000.slice/user@1000.service/app.slice/app-io.github.wiiznokes.fan\\x2dcontrol@a1b2.service\n",
            "0::/user.slice/user-1000.slice/user@1000.service/app.slice/run-u42.service\n",
            "0::/user.slice/user-1000.slice/session-2.scope\n",
        ] {
            assert_eq!(parse_cgroup(launched), None, "{launched}");
        }
    }
}
