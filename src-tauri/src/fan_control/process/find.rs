use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

use super::service::{ServiceUnit, service_of};


#[derive(Debug, Clone, PartialEq)]
pub struct RunningInstance {
    pub pid: u32,
    /// Its command line, when the system lets this editor read it (Windows
    /// hides an administrator process's from a program that is not one).
    pub cmd: Vec<String>,
    /// The program file, when the system lets this editor read it.
    pub exe: Option<String>,
    /// The systemd service running it, if one does: restarted through
    /// systemd rather than by hand, or systemd would start a second copy.
    pub service: Option<ServiceUnit>,
}

/// Every running fan-control, whichever installation it came from.
pub fn find_running() -> Vec<RunningInstance> {
    let Ok(mut system) = System::new() else {
        return Vec::new();
    };
    system.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing()
            .with_cmd(UpdateKind::Always)
            .with_exe(UpdateKind::Always)
            .without_tasks(),
    );
    let mut found: Vec<RunningInstance> = system
        .processes()
        .values()
        .filter(|p| p.thread_kind().is_none())
        .filter(|p| is_fan_control(&p.name().to_string_lossy()))
        .map(|p| {
            let pid = p.pid().as_u32();
            RunningInstance {
                pid,
                cmd: p.cmd().iter().map(|a| a.to_string_lossy().into_owned()).collect(),
                exe: p.exe().map(|e| e.to_string_lossy().into_owned()),
                service: service_of(pid),
            }
        })
        .collect();
    found.sort_by_key(|r| r.pid);
    found
}

fn is_fan_control(process_name: &str) -> bool {
    process_name == "fan-control" || process_name.eq_ignore_ascii_case("fan-control.exe")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_fan_control_by_process_name() {
        assert!(is_fan_control("fan-control"));
        assert!(is_fan_control("fan-control.exe"));
        assert!(is_fan_control("FAN-CONTROL.EXE"));
        assert!(!is_fan_control("LibreHardwareMonitorWrapper.exe"));
        assert!(!is_fan_control("fan-control-studio.exe"));
    }
}
