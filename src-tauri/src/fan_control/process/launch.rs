use std::process::{Command, Stdio};

use super::RunningInstance;
use crate::error::{Error, Result};
use crate::fan_control::install::{InstallKind, Installation, Launch};

/// The command that starts fan-control again as `previous` was started, with
/// `config` as its configuration.
pub fn launch_command(install: &Installation, previous: Option<&RunningInstance>, config: &str) -> Launch {
    let mut launch = match previous.filter(|instance| !instance.cmd.is_empty()) {
        Some(previous) => relaunch(install, previous),
        None => install.launch.clone(),
    };
    point_config_argument_at(&mut launch.args, config);
    launch
}

/// The command `previous` was started with.
fn relaunch(install: &Installation, previous: &RunningInstance) -> Launch {
    let args = previous.cmd[1..].iter().cloned();
    // Inside the sandbox the program is /app/bin/fan-control, started from
    // outside through flatpak.
    if install.kind == InstallKind::Flatpak {
        let mut launch = install.launch.clone();
        launch.args.extend(args);
        return launch;
    }
    // The program file itself: the command line may name it relatively.
    let program = previous.exe.clone().unwrap_or_else(|| previous.cmd[0].clone());
    Launch { program, args: args.collect() }
}

/// A `-c`/`--config` argument overrides the configuration named in
/// fan-control's settings, so it is pointed at `config`.
fn point_config_argument_at(args: &mut [String], config: &str) {
    let mut index = 0;
    while index < args.len() {
        let arg = &args[index];
        if (arg == "-c" || arg == "--config") && index + 1 < args.len() {
            args[index + 1] = config.to_string();
            index += 2;
            continue;
        }
        if arg.starts_with("--config=") {
            args[index] = format!("--config={config}");
        } else if arg.len() > 2 && arg.starts_with("-c") && !arg.starts_with("--") {
            args[index] = format!("-c{config}");
        }
        index += 1;
    }
}

/// Starts fan-control in the background, detached from this editor, with
/// this process's rights.
pub fn spawn_detached(launch: &Launch) -> Result<()> {
    let program = &launch.program;
    let mut command = Command::new(program);
    command.args(&launch.args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let mut child = command.spawn().map_err(|error| Error::io(format!("Could not start {program}"), error))?;
    // Reaped when it exits, so it does not linger as a zombie while this
    // editor runs.
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::fan_control::install::FLATPAK_ID;

    fn install(kind: InstallKind) -> Installation {
        Installation {
            kind,
            launch: match kind {
                InstallKind::Flatpak => crate::install::flatpak_launch(),
                _ => Launch::program("/usr/bin/fan-control"),
            },
            config_dir: PathBuf::from("/c"),
            cache_dir: PathBuf::from("/k"),
        }
    }

    fn running(cmd: &[&str]) -> RunningInstance {
        RunningInstance {
            pid: 1,
            cmd: cmd.iter().map(|arg| arg.to_string()).collect(),
            exe: None,
            service: None,
        }
    }

    /// The launch for a command line: its program, then its arguments.
    fn launch(command: &[&str]) -> Launch {
        Launch {
            program: command[0].to_string(),
            args: command[1..].iter().map(|arg| arg.to_string()).collect(),
        }
    }

    #[test]
    fn starts_again_with_the_same_arguments() {
        let previous = running(&["/opt/fan-control", "--cli", "--info"]);
        let command = launch_command(&install(InstallKind::Native), Some(&previous), "quiet");
        assert_eq!(command, launch(&["/opt/fan-control", "--cli", "--info"]));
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
            let command = launch_command(&native, Some(&running(&before)), "new one");
            assert_eq!(command, launch(&after));
        }
    }

    #[test]
    fn uses_the_installation_command_when_the_previous_one_is_unknown() {
        let hidden = running(&[]);
        let command = launch_command(&install(InstallKind::Native), Some(&hidden), "quiet");
        assert_eq!(command, launch(&["/usr/bin/fan-control"]));
        let command = launch_command(&install(InstallKind::Native), None, "quiet");
        assert_eq!(command, launch(&["/usr/bin/fan-control"]));
    }

    #[test]
    fn starts_a_flatpak_through_flatpak() {
        let previous = running(&["/app/bin/fan-control", "--cli"]);
        let command = launch_command(&install(InstallKind::Flatpak), Some(&previous), "quiet");
        assert_eq!(command, launch(&["flatpak", "run", FLATPAK_ID, "--cli"]));
    }

    #[test]
    fn starts_the_program_file_when_the_command_line_names_it_relatively() {
        let previous = RunningInstance {
            exe: Some("/usr/local/bin/fan-control".into()),
            ..running(&["fan-control", "--cli"])
        };
        let command = launch_command(&install(InstallKind::Native), Some(&previous), "quiet");
        assert_eq!(command, launch(&["/usr/local/bin/fan-control", "--cli"]));
    }

}
