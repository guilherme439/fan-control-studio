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

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::install::Installation;
use crate::process::{RunningInstance, ServiceUnit};
use crate::{process, settings};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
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
    apply_with(install, name, start, &mut RealProcesses { owner })
}

/// What applying does to programs, behind a trait so the order of the steps
/// can be tested without a real fan-control.
trait Processes {
    fn find_running(&mut self) -> Vec<RunningInstance>;
    fn stop(&mut self, install: &Installation, instances: &[RunningInstance]) -> Result<()>;
    fn restart_service(&mut self, unit: &ServiceUnit) -> Result<()>;
    fn spawn(&mut self, command: &[String]) -> Result<()>;
}

struct RealProcesses {
    owner: Option<isize>,
}

impl Processes for RealProcesses {
    fn find_running(&mut self) -> Vec<RunningInstance> {
        process::find_running()
    }
    fn stop(&mut self, install: &Installation, instances: &[RunningInstance]) -> Result<()> {
        process::stop(install, instances, self.owner)
    }
    fn restart_service(&mut self, unit: &ServiceUnit) -> Result<()> {
        process::restart_service(unit)
    }
    fn spawn(&mut self, command: &[String]) -> Result<()> {
        process::spawn_detached(command, self.owner)
    }
}

fn apply_with(install: &Installation, name: &str, start: bool, processes: &mut impl Processes) -> Result<ApplyOutcome> {
    crate::store::validate_name(name)?;
    let running = processes.find_running();
    let (services, plain): (Vec<_>, Vec<_>) = running.iter().cloned().partition(|r| r.service.is_some());

    processes.stop(install, &plain)?;

    settings::set_current_config(&install.config_dir, Some(name))?;
    clear_cache(install)?;

    let mut started = false;
    for unit in services.iter().filter_map(|r| r.service.as_ref()) {
        processes.restart_service(unit)?;
        started = true;
    }
    if !plain.is_empty() || (services.is_empty() && start) {
        let command = process::launch_command(install, plain.first(), name)
            .ok_or_else(|| Error::msg("The configuration is set, but fan-control was not found, so it could not be started"))?;
        processes.spawn(&command)?;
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

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;
    use crate::install::InstallKind;

    /// Stands in for fan-control and the system: records what applying does,
    /// and on being stopped writes the cache as fan-control does on exit.
    #[derive(Default)]
    struct Fake {
        running: Vec<RunningInstance>,
        stop_fails: bool,
        calls: Vec<String>,
        /// `current_config` in the settings at the moment of the stop.
        config_when_stopped: Option<Option<String>>,
    }

    impl Processes for Fake {
        fn find_running(&mut self) -> Vec<RunningInstance> {
            self.calls.push("find".into());
            self.running.clone()
        }
        fn stop(&mut self, install: &Installation, instances: &[RunningInstance]) -> Result<()> {
            let pids: Vec<String> = instances.iter().map(|r| r.pid.to_string()).collect();
            self.calls.push(format!("stop [{}]", pids.join(" ")));
            if self.stop_fails {
                return Err(Error::msg("fan-control did not stop"));
            }
            self.config_when_stopped = Some(settings::read(&install.config_dir).unwrap().current_config);
            if !instances.is_empty() {
                std::fs::create_dir_all(&install.cache_dir).unwrap();
                std::fs::write(install.cached_config(), "# what fan-control had in memory\n").unwrap();
            }
            Ok(())
        }
        fn restart_service(&mut self, unit: &ServiceUnit) -> Result<()> {
            self.calls.push(format!("restart {}", unit.name));
            Ok(())
        }
        fn spawn(&mut self, command: &[String]) -> Result<()> {
            self.calls.push(format!("spawn {}", command.join(" ")));
            Ok(())
        }
    }

    fn install(root: &Path, launch: Option<&[&str]>) -> Installation {
        let config_dir = root.join("config");
        std::fs::create_dir_all(&config_dir).unwrap();
        std::fs::write(config_dir.join("settings.toml"), "theme = \"Dark\"\ncurrent_config = \"old\"\n").unwrap();
        Installation {
            id: "native".into(),
            kind: InstallKind::Native,
            label: "fan-control".into(),
            launch: launch.map(|l| l.iter().map(|s| s.to_string()).collect()),
            config_dir,
            cache_dir: root.join("cache"),
            version: None,
            has_settings: true,
        }
    }

    fn instance(pid: u32, cmd: &[&str], service: Option<&str>) -> RunningInstance {
        RunningInstance {
            pid,
            cmd: cmd.iter().map(|s| s.to_string()).collect(),
            exe: None,
            service: service.map(|name| ServiceUnit { name: name.into(), user: true }),
        }
    }

    fn current_config(install: &Installation) -> Option<String> {
        settings::read(&install.config_dir).unwrap().current_config
    }

    #[test]
    fn restarts_a_running_fan_control_with_the_new_configuration() {
        let root = tempfile::tempdir().unwrap();
        let install = install(root.path(), Some(&["/usr/bin/fan-control"]));
        let mut fake = Fake {
            running: vec![instance(7, &["/opt/fan-control", "--cli", "-c", "old"], None)],
            ..Default::default()
        };

        let outcome = apply_with(&install, "quiet", false, &mut fake).unwrap();

        assert_eq!(fake.calls, ["find", "stop [7]", "spawn /opt/fan-control --cli -c quiet"]);
        assert_eq!(fake.config_when_stopped, Some(Some("old".into())), "stopped before the settings changed");
        assert_eq!(current_config(&install).as_deref(), Some("quiet"));
        assert!(
            !install.cached_config().exists(),
            "the cache fan-control wrote while stopping is deleted, or it would load that instead"
        );
        assert_eq!(serde_json::to_value(&outcome).unwrap(), serde_json::json!({ "wasRunning": true, "started": true }));
    }

    #[test]
    fn restarts_a_service_through_systemd_rather_than_starting_a_second_copy() {
        let root = tempfile::tempdir().unwrap();
        let install = install(root.path(), Some(&["/usr/bin/fan-control"]));
        let mut fake = Fake {
            running: vec![instance(9, &["/usr/bin/fan-control", "--cli"], Some("fan-control.service"))],
            ..Default::default()
        };

        let outcome = apply_with(&install, "quiet", true, &mut fake).unwrap();

        assert_eq!(fake.calls, ["find", "stop []", "restart fan-control.service"]);
        assert_eq!(current_config(&install).as_deref(), Some("quiet"));
        assert_eq!(outcome, ApplyOutcome { was_running: true, started: true });
    }

    #[test]
    fn starts_a_stopped_fan_control_only_when_asked() {
        let root = tempfile::tempdir().unwrap();
        let install = install(root.path(), Some(&["/usr/bin/fan-control"]));
        std::fs::create_dir_all(&install.cache_dir).unwrap();
        std::fs::write(install.cached_config(), "stale").unwrap();

        let mut fake = Fake::default();
        let outcome = apply_with(&install, "quiet", false, &mut fake).unwrap();
        assert_eq!(fake.calls, ["find", "stop []"]);
        assert_eq!(outcome, ApplyOutcome { was_running: false, started: false });
        assert_eq!(current_config(&install).as_deref(), Some("quiet"), "loaded at its next start");
        assert!(!install.cached_config().exists(), "a stale cache would win at the next start");

        let mut fake = Fake::default();
        let outcome = apply_with(&install, "quiet", true, &mut fake).unwrap();
        assert_eq!(fake.calls, ["find", "stop []", "spawn /usr/bin/fan-control"]);
        assert_eq!(outcome, ApplyOutcome { was_running: false, started: true });
    }

    #[test]
    fn changes_nothing_when_fan_control_cannot_be_stopped() {
        let root = tempfile::tempdir().unwrap();
        let install = install(root.path(), Some(&["/usr/bin/fan-control"]));
        std::fs::create_dir_all(&install.cache_dir).unwrap();
        std::fs::write(install.cached_config(), "kept").unwrap();
        let mut fake = Fake {
            running: vec![instance(7, &["/usr/bin/fan-control"], None)],
            stop_fails: true,
            ..Default::default()
        };

        assert!(apply_with(&install, "quiet", true, &mut fake).is_err());
        assert_eq!(fake.calls, ["find", "stop [7]"], "nothing started");
        assert_eq!(current_config(&install).as_deref(), Some("old"));
        assert!(install.cached_config().exists());
    }

    #[test]
    fn sets_the_configuration_even_when_fan_control_cannot_be_found_to_start() {
        let root = tempfile::tempdir().unwrap();
        let install = install(root.path(), None);
        let mut fake = Fake::default();

        let error = apply_with(&install, "quiet", true, &mut fake).unwrap_err().to_string();
        assert!(error.contains("The configuration is set"), "{error}");
        assert_eq!(current_config(&install).as_deref(), Some("quiet"));
    }

    #[test]
    fn refuses_a_name_fan_control_could_not_use_before_touching_anything() {
        let root = tempfile::tempdir().unwrap();
        let install = install(root.path(), Some(&["/usr/bin/fan-control"]));
        let mut fake = Fake {
            running: vec![instance(7, &["/usr/bin/fan-control"], None)],
            ..Default::default()
        };

        assert!(apply_with(&install, "../elsewhere", true, &mut fake).is_err());
        assert!(fake.calls.is_empty(), "{:?}", fake.calls);
        assert_eq!(current_config(&install).as_deref(), Some("old"));
    }
}
