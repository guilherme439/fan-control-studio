//! Running fan-control: finding it, stopping it, starting it again.
//!
//! fan-control reads its configuration only when it starts and offers no way
//! to ask a running instance to reload, so making it use a new configuration
//! means stopping it and starting it again. It is started again the way it
//! was started (same program, same arguments), so a user who runs it with
//! `--cli`, or as a service, keeps running it that way.

use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use serde::Serialize;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

use crate::elevation;
use crate::error::{Error, Result};
use crate::install::{FLATPAK_ID, InstallKind, Installation};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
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

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ServiceUnit {
    pub name: String,
    /// A user service (`systemctl --user`) rather than a system one.
    pub user: bool,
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

/// Stops `instances`, waiting until they are gone.
///
/// On Windows, fan-control's hardware helper hands every fan back to the
/// motherboard when fan-control disconnects from it. On Linux fan-control
/// installs no signal handler, so the fans it drove stay at their last speed
/// until the next instance takes over; [`restart`] starts it straight away.
pub fn stop(install: &Installation, instances: &[RunningInstance], owner: Option<isize>) -> Result<()> {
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

    // A fan-control running as administrator cannot be stopped by a program
    // that is not one: ask for the rights, once, for all of them.
    if refused && cfg!(windows) && !elevation::is_elevated() {
        #[cfg(windows)]
        {
            let mut args = vec!["/F".to_string()];
            for pid in &pids {
                args.push("/PID".into());
                args.push(pid.to_string());
            }
            elevation::run_elevated("taskkill.exe", &args, owner, Some(Duration::from_secs(20)))?;
        }
    }
    let _ = owner;

    if wait_until_gone(&pids, Duration::from_secs(5)) {
        Ok(())
    } else {
        Err(Error::msg("fan-control did not stop"))
    }
}

fn wait_until_gone(pids: &[u32], timeout: Duration) -> bool {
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

/// The command that starts fan-control again as `previous` was started, with
/// `config` as its configuration.
pub fn launch_command(install: &Installation, previous: Option<&RunningInstance>, config: &str) -> Option<Vec<String>> {
    let previous_args = previous.filter(|p| !p.cmd.is_empty()).map(|p| p.cmd[1..].to_vec());
    let mut command = match (install.kind, previous_args) {
        // Inside the sandbox the program is /app/bin/fan-control; from
        // outside it is started through flatpak.
        (InstallKind::Flatpak, Some(args)) => {
            let mut c: Vec<String> = vec!["flatpak".into(), "run".into(), FLATPAK_ID.into()];
            c.extend(args);
            c
        }
        (_, Some(args)) => {
            // The program file itself: the command line may name it relatively.
            let previous = previous?;
            let program = previous.exe.clone().unwrap_or_else(|| previous.cmd[0].clone());
            let mut c = vec![program];
            c.extend(args);
            c
        }
        (_, None) => install.launch.clone()?,
    };
    replace_config_argument(&mut command, config);
    Some(command)
}

/// A `-c`/`--config` argument would override the configuration chosen in
/// fan-control's settings: point it at the new one.
fn replace_config_argument(command: &mut [String], config: &str) {
    let mut i = 1;
    while i < command.len() {
        let arg = command[i].clone();
        if (arg == "-c" || arg == "--config") && i + 1 < command.len() {
            command[i + 1] = config.to_string();
            i += 2;
            continue;
        }
        if arg.starts_with("--config=") {
            command[i] = format!("--config={config}");
        } else if arg.len() > 2 && arg.starts_with("-c") && !arg.starts_with("--") {
            command[i] = format!("-c{config}");
        }
        i += 1;
    }
}

/// Starts fan-control in the background, detached from this editor.
pub fn spawn_detached(command: &[String], owner: Option<isize>) -> Result<()> {
    let (program, args) = command.split_first().ok_or_else(|| Error::msg("There is no command to start fan-control with"))?;

    #[cfg(windows)]
    {
        if !elevation::is_elevated() {
            elevation::run_elevated(program, args, owner, None)?;
            return Ok(());
        }
    }
    let _ = owner;

    let mut cmd = Command::new(program);
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = cmd.spawn().map_err(|e| Error::io(format!("Could not start {program}"), e))?;
    // Reap it when it exits, so it does not linger as a zombie while this
    // editor runs.
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

/// Runs fan-control with `args` and waits for it: `--write-hardware`.
pub fn run_and_wait(install: &Installation, args: &[&str], owner: Option<isize>, timeout: Duration) -> Result<()> {
    let launch = install.launch.as_ref().ok_or_else(|| Error::msg("fan-control was not found, so it cannot be run"))?;
    let (program, base_args) = launch.split_first().ok_or_else(|| Error::msg("fan-control was not found, so it cannot be run"))?;
    let mut all_args: Vec<String> = base_args.to_vec();
    all_args.extend(args.iter().map(|a| a.to_string()));

    #[cfg(windows)]
    {
        if !elevation::is_elevated() {
            let code = elevation::run_elevated(program, &all_args, owner, Some(timeout))?;
            return match code {
                Some(0) | None => Ok(()),
                Some(code) => Err(Error::msg(format!("fan-control exited with code {code}"))),
            };
        }
    }
    let _ = owner;

    let mut cmd = Command::new(program);
    cmd.args(&all_args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let child = cmd.spawn().map_err(|e| Error::io(format!("Could not run {program}"), e))?;
    wait_for(child, timeout)
}

/// Waits for fan-control, started with its error output piped, to finish.
/// A failure is reported with the last line it printed.
fn wait_for(mut child: Child, timeout: Duration) -> Result<()> {
    let output = child.stderr.take().map(read_in_background);
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait().map_err(|e| Error::io("Could not wait for fan-control", e))? {
            Some(status) if status.success() => return Ok(()),
            Some(status) => {
                let stderr = output.map(|o| o.finish()).unwrap_or_default();
                let last = stderr.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("").trim().to_string();
                return Err(Error::msg(format!("fan-control exited with {status}{}{last}", if last.is_empty() { "" } else { ": " })));
            }
            None if Instant::now() >= deadline => {
                let _ = child.kill();
                return Err(Error::msg(format!("fan-control did not finish within {} seconds", timeout.as_secs())));
            }
            None => std::thread::sleep(Duration::from_millis(100)),
        }
    }
}

/// A program's output, read as it comes: one whose output nobody reads stops
/// when the pipe fills, and never finishes.
struct BackgroundOutput {
    /// The end of the output, at most [`OUTPUT_KEPT`] bytes.
    tail: std::sync::Arc<std::sync::Mutex<Vec<u8>>>,
    done: std::sync::mpsc::Receiver<()>,
}

const OUTPUT_KEPT: usize = 64 * 1024;

fn read_in_background(mut pipe: impl std::io::Read + Send + 'static) -> BackgroundOutput {
    let tail = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let (finished, done) = std::sync::mpsc::channel();
    let writer = tail.clone();
    std::thread::spawn(move || {
        let mut chunk = [0u8; 8192];
        while let Ok(n) = pipe.read(&mut chunk) {
            if n == 0 {
                break;
            }
            let mut tail = writer.lock().unwrap();
            tail.extend_from_slice(&chunk[..n]);
            let excess = tail.len().saturating_sub(OUTPUT_KEPT);
            tail.drain(..excess);
        }
        let _ = finished.send(());
    });
    BackgroundOutput { tail, done }
}

impl BackgroundOutput {
    /// What the program printed. A helper it started may still hold the pipe
    /// open, so this waits for the end only briefly.
    fn finish(self) -> String {
        let _ = self.done.recv_timeout(Duration::from_secs(2));
        String::from_utf8_lossy(&self.tail.lock().unwrap()).into_owned()
    }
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
    .map_err(|e| Error::io(format!("Could not restart {}", unit.name), e))?;
    if status.success() {
        Ok(())
    } else {
        Err(Error::msg(format!("Restarting {} failed ({status})", unit.name)))
    }
}

#[cfg(target_os = "linux")]
fn service_of(pid: u32) -> Option<ServiceUnit> {
    let cgroup = std::fs::read_to_string(format!("/proc/{pid}/cgroup")).ok()?;
    parse_cgroup(&cgroup)
}

#[cfg(not(target_os = "linux"))]
fn service_of(_pid: u32) -> Option<ServiceUnit> {
    None
}

/// The service a process runs in, from its `/proc/<pid>/cgroup`.
///
/// Desktop launchers put apps in units too (`app-…scope`, or `app-…@….service`
/// on KDE), and `systemd-run` makes `run-…` ones; those are not services to
/// restart.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn parse_cgroup(cgroup: &str) -> Option<ServiceUnit> {
    let path = cgroup.lines().find_map(|l| l.strip_prefix("0::"))?;
    let unit = path.rsplit('/').next()?;
    if !unit.ends_with(".service") || unit.starts_with("app-") || unit.starts_with("run-") || unit.starts_with("user@") {
        return None;
    }
    Some(ServiceUnit {
        name: unit.to_string(),
        user: path.contains("/user@"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn install(kind: InstallKind) -> Installation {
        Installation {
            id: "test".into(),
            kind,
            label: "fan-control".into(),
            launch: Some(match kind {
                InstallKind::Flatpak => vec!["flatpak".into(), "run".into(), FLATPAK_ID.into()],
                _ => vec!["/usr/bin/fan-control".into()],
            }),
            config_dir: PathBuf::from("/c"),
            cache_dir: PathBuf::from("/k"),
            version: None,
            has_settings: true,
        }
    }

    fn running(cmd: &[&str]) -> RunningInstance {
        RunningInstance {
            pid: 1,
            cmd: cmd.iter().map(|s| s.to_string()).collect(),
            exe: None,
            service: None,
        }
    }

    fn strings(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn starts_again_with_the_same_arguments() {
        let previous = running(&["/opt/fan-control", "--cli", "--info"]);
        let command = launch_command(&install(InstallKind::Native), Some(&previous), "quiet").unwrap();
        assert_eq!(command, strings(&["/opt/fan-control", "--cli", "--info"]));
    }

    #[test]
    fn points_a_config_argument_at_the_new_configuration() {
        let native = install(InstallKind::Native);
        for (before, after) in [
            (vec!["fc", "-c", "old"], vec!["fc", "-c", "new one"]),
            (vec!["fc", "--config", "old", "--cli"], vec!["fc", "--config", "new one", "--cli"]),
            (vec!["fc", "--config=old"], vec!["fc", "--config=new one"]),
            (vec!["fc", "-cold"], vec!["fc", "-cnew one"]),
        ] {
            let command = launch_command(&native, Some(&running(&before)), "new one").unwrap();
            assert_eq!(command, strings(&after));
        }
    }

    #[test]
    fn uses_the_installation_command_when_the_previous_one_is_unknown() {
        let hidden = running(&[]);
        let command = launch_command(&install(InstallKind::Native), Some(&hidden), "quiet").unwrap();
        assert_eq!(command, strings(&["/usr/bin/fan-control"]));
        let command = launch_command(&install(InstallKind::Native), None, "quiet").unwrap();
        assert_eq!(command, strings(&["/usr/bin/fan-control"]));
    }

    #[test]
    fn starts_a_flatpak_through_flatpak() {
        let previous = running(&["/app/bin/fan-control", "--cli"]);
        let command = launch_command(&install(InstallKind::Flatpak), Some(&previous), "quiet").unwrap();
        assert_eq!(command, strings(&["flatpak", "run", FLATPAK_ID, "--cli"]));
    }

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

    #[test]
    fn recognises_fan_control_by_process_name() {
        assert!(is_fan_control("fan-control"));
        assert!(is_fan_control("fan-control.exe"));
        assert!(is_fan_control("FAN-CONTROL.EXE"));
        assert!(!is_fan_control("LibreHardwareMonitorWrapper.exe"));
        assert!(!is_fan_control("fan-control-studio.exe"));
    }

    #[test]
    fn starts_the_program_file_when_the_command_line_names_it_relatively() {
        let previous = RunningInstance {
            exe: Some("/usr/local/bin/fan-control".into()),
            ..running(&["fan-control", "--cli"])
        };
        let command = launch_command(&install(InstallKind::Native), Some(&previous), "quiet").unwrap();
        assert_eq!(command, strings(&["/usr/local/bin/fan-control", "--cli"]));
    }

    #[test]
    fn cannot_start_what_it_cannot_find() {
        let mut nowhere = install(InstallKind::Native);
        nowhere.launch = None;
        assert_eq!(launch_command(&nowhere, None, "quiet"), None);
        assert_eq!(launch_command(&nowhere, Some(&running(&[])), "quiet"), None);
    }

    /// A harmless stand-in for fan-control: a shell running `script`, with
    /// its error output piped as `run_and_wait` pipes fan-control's.
    fn shell(script: &str) -> Child {
        #[cfg(windows)]
        let mut command = {
            // cmd parses its own command line; Rust's quoting would get in the way.
            use std::os::windows::process::CommandExt;
            let mut c = Command::new("cmd");
            c.arg("/C").raw_arg(script);
            c
        };
        #[cfg(not(windows))]
        let mut command = {
            let mut c = Command::new("sh");
            c.arg("-c").arg(script);
            c
        };
        command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().unwrap()
    }

    #[test]
    fn waiting_reports_a_failure_with_the_last_line_printed() {
        assert!(wait_for(shell("exit 0"), Duration::from_secs(20)).is_ok());

        let script = if cfg!(windows) {
            "echo starting 1>&2 & echo no driver found 1>&2 & exit 3"
        } else {
            "echo starting >&2; echo no driver found >&2; exit 3"
        };
        let error = wait_for(shell(script), Duration::from_secs(20)).unwrap_err().to_string();
        assert!(error.starts_with("fan-control exited with "), "{error}");
        assert!(error.contains('3'), "the exit code: {error}");
        assert!(error.ends_with(": no driver found"), "{error}");
    }

    #[test]
    fn waiting_gives_up_and_stops_a_program_that_hangs() {
        let mut command = if cfg!(windows) {
            let mut c = Command::new("ping");
            c.args(["-n", "30", "127.0.0.1"]);
            c
        } else {
            let mut c = Command::new("sleep");
            c.arg("30");
            c
        };
        let child = command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().unwrap();
        let pid = Pid::from_u32(child.id());
        let started = Instant::now();

        let error = wait_for(child, Duration::from_millis(300)).unwrap_err().to_string();
        assert!(error.contains("did not finish"), "{error}");
        assert!(started.elapsed() < Duration::from_secs(10));
        assert!(wait_until_gone(&[pid.as_u32()], Duration::from_secs(5)), "it is stopped, not left running");
    }

    #[test]
    fn waiting_survives_a_program_that_prints_a_lot() {
        // More than a pipe holds: if nobody reads it, the program blocks
        // writing and never finishes.
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("log.txt");
        let mut text = "warning: a sensor could not be read\n".repeat(20_000);
        text.push_str("the last line\n");
        std::fs::write(&file, text).unwrap();
        let script = if cfg!(windows) {
            format!("type \"{}\" 1>&2 & exit 1", file.display())
        } else {
            format!("cat '{}' >&2; exit 1", file.display())
        };

        let error = wait_for(shell(&script), Duration::from_secs(20)).unwrap_err().to_string();
        assert!(error.ends_with(": the last line"), "{}", &error[..error.len().min(300)]);
    }

    #[test]
    fn waiting_does_not_hang_on_a_helper_that_keeps_the_output_open() {
        // fan-control starts a hardware helper on Windows, which inherits its
        // output and can outlive it. The helper here lives ten seconds;
        // waiting for it is bounded to two.
        let script = if cfg!(windows) {
            "start /b ping -n 11 127.0.0.1 >nul & echo no driver found 1>&2 & exit 1"
        } else {
            "sleep 10 & echo no driver found >&2; exit 1"
        };
        let child = shell(script);
        let started = Instant::now();
        let error = wait_for(child, Duration::from_secs(20)).unwrap_err().to_string();
        assert!(error.ends_with(": no driver found"), "{error}");
        assert!(started.elapsed() < Duration::from_secs(8), "took {:?}", started.elapsed());
    }
}
