use std::process::{Command, Stdio};

use crate::error::{Error, Result};
use crate::fan_control::install::Launch;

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
