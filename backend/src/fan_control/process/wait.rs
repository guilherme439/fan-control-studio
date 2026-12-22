use std::io::Read;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::error::{Error, Result};
use crate::fan_control::install::Launch;

/// Runs fan-control with `args` and waits for it: `--write-hardware`.
pub fn run_and_wait(launch: &Launch, args: &[&str], timeout: Duration) -> Result<()> {
    let program = &launch.program;
    let mut command = Command::new(program);
    command.args(&launch.args).args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let child = command.spawn().map_err(|error| Error::io(format!("Could not run {program}"), error))?;
    wait_for(child, timeout)
}

/// Waits for fan-control, started with its error output piped, to finish.
/// A failure is reported with the last line it printed.
fn wait_for(mut child: Child, timeout: Duration) -> Result<()> {
    let output = child.stderr.take().map(read_in_background);
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait().map_err(|error| Error::io("Could not wait for fan-control", error))? {
            Some(status) if status.success() => return Ok(()),
            Some(status) => {
                let stderr = output.map(BackgroundOutput::finish).unwrap_or_default();
                let last_line = stderr.lines().map(str::trim).rfind(|line| !line.is_empty());
                return Err(match last_line {
                    Some(line) => Error::msg(format!("fan-control exited with {status}: {line}")),
                    None => Error::msg(format!("fan-control exited with {status}")),
                });
            }
            None if Instant::now() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(Error::msg(format!("fan-control did not finish within {} seconds", timeout.as_secs())));
            }
            None => std::thread::sleep(Duration::from_millis(100)),
        }
    }
}

/// A program's output, read as it comes, so the program never blocks on a
/// full pipe.
struct BackgroundOutput {
    /// The end of the output, at most [`OUTPUT_KEPT`] bytes.
    tail: Arc<Mutex<Vec<u8>>>,
    done: Receiver<()>,
}

const OUTPUT_KEPT: usize = 64 * 1024;

fn read_in_background(mut pipe: impl Read + Send + 'static) -> BackgroundOutput {
    let tail = Arc::new(Mutex::new(Vec::new()));
    let (finished, done) = mpsc::channel();
    let writer = tail.clone();
    std::thread::spawn(move || {
        let mut chunk = [0u8; 8192];
        while let Ok(length) = pipe.read(&mut chunk) {
            if length == 0 {
                break;
            }
            let mut tail = writer.lock().unwrap();
            tail.extend_from_slice(&chunk[..length]);
            let excess = tail.len().saturating_sub(OUTPUT_KEPT);
            tail.drain(..excess);
        }
        let _ = finished.send(());
    });
    BackgroundOutput { tail, done }
}

impl BackgroundOutput {
    /// What the program printed. A program it started may hold the pipe open,
    /// so this waits for the end only briefly.
    fn finish(self) -> String {
        let _ = self.done.recv_timeout(Duration::from_secs(2));
        String::from_utf8_lossy(&self.tail.lock().unwrap()).into_owned()
    }
}

#[cfg(test)]
mod tests {
    use sysinfo::{Pid, ProcessesToUpdate, System};

    use super::*;

    /// A harmless stand-in for fan-control: a shell running `script`, with
    /// its error output piped as `run_and_wait` pipes fan-control's.
    fn shell(script: &str) -> Child {
        #[cfg(windows)]
        let mut command = {
            // cmd parses its own command line; Rust's quoting would get in the way.
            use std::os::windows::process::CommandExt;
            let mut command = Command::new("cmd");
            command.arg("/C").raw_arg(script);
            command
        };
        #[cfg(not(windows))]
        let mut command = {
            let mut command = Command::new("sh");
            command.arg("-c").arg(script);
            command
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
        let mut system = System::new().unwrap();
        system.refresh_processes(ProcessesToUpdate::Some(&[pid]), true);
        assert!(system.process(pid).is_none(), "it is stopped, not left running");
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
