//! The administrator helper, end to end: this program started in helper
//! mode with the arguments the window gives it, talking over a real pipe.
//! The one thing left out is the permission prompt: here it is started
//! plainly, so it has the test's rights, and is only asked things that change
//! nothing.
#![cfg(windows)]

use std::os::windows::io::IntoRawHandle;
use std::process::{Child, Command, ExitStatus};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use fan_control_studio_lib::elevation::Process;
use fan_control_studio_lib::error::Error;
use fan_control_studio_lib::helper::Helper;
use fan_control_studio_lib::privileged::Request;

const PROGRAM: &str = env!("CARGO_BIN_EXE_fan-control-studio");

/// A helper started as this program, plainly. The process ids of every
/// helper it starts go into `started`.
fn plain_helper(started: Arc<Mutex<Vec<u32>>>) -> Helper {
    Helper::with_starter(move |args, _owner| {
        let child = Command::new(PROGRAM).args(args).spawn().map_err(|e| Error::io("Could not start the helper", e))?;
        started.lock().unwrap().push(child.id());
        Ok(unsafe { Process::from_raw(child.into_raw_handle() as _) })
    })
}

fn is_running(pid: u32) -> bool {
    let output = Command::new("tasklist").args(["/FI", &format!("PID eq {pid}"), "/NH"]).output().unwrap();
    String::from_utf8_lossy(&output.stdout).contains(&pid.to_string())
}

fn ends_within(pid: u32, timeout: Duration) -> bool {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if !is_running(pid) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}

#[test]
fn the_program_serves_the_window_in_helper_mode_and_ends_with_it() {
    let started = Arc::new(Mutex::new(Vec::new()));
    let helper = plain_helper(started.clone());

    assert_eq!(helper.run(&Request::Ping, None).unwrap(), serde_json::Value::Null);
    // It finds installations itself, and refuses one it does not find.
    let error = helper.run(&Request::Start { install: "no-such-installation".into() }, None).unwrap_err();
    assert!(error.to_string().contains("no-such-installation"), "{error}");
    assert_eq!(started.lock().unwrap().len(), 1, "one helper serves every request");

    let pid = started.lock().unwrap()[0];
    assert!(is_running(pid));
    drop(helper);
    assert!(ends_within(pid, Duration::from_secs(10)), "the helper ends when the window lets it go");
}

#[test]
fn a_helper_that_has_gone_is_started_again_on_the_next_request() {
    let started = Arc::new(Mutex::new(Vec::new()));
    let helper = plain_helper(started.clone());
    helper.start(None).unwrap();
    let first = started.lock().unwrap()[0];

    Command::new("taskkill").args(["/F", "/PID", &first.to_string()]).output().unwrap();
    assert!(ends_within(first, Duration::from_secs(10)));

    let error = helper.run(&Request::Ping, None).unwrap_err();
    assert!(error.to_string().contains("stopped answering"), "{error}");
    assert_eq!(helper.run(&Request::Ping, None).unwrap(), serde_json::Value::Null);
    let second = started.lock().unwrap()[1];
    assert_ne!(first, second);
    drop(helper);
    assert!(ends_within(second, Duration::from_secs(10)));
}

/// Runs this program with `args`, which must make it exit on its own.
fn exit_status(args: &[&str]) -> ExitStatus {
    let mut child: Child = Command::new(PROGRAM).args(args).spawn().unwrap();
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        if let Some(status) = child.try_wait().unwrap() {
            return status;
        }
        if Instant::now() > deadline {
            let _ = child.kill();
            panic!("{args:?} did not exit: it may have opened the window");
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

#[test]
fn helper_mode_refuses_arguments_the_window_would_not_give() {
    assert_eq!(exit_status(&["--privileged-helper"]).code(), Some(2));
    assert_eq!(exit_status(&["--privileged-helper", r"\\.\pipe\someone-else", "42"]).code(), Some(2));
    assert_eq!(exit_status(&["--privileged-helper", r"\\.\pipe\fan-control-studio-1-ab", "not-a-pid"]).code(), Some(2));
    assert_eq!(exit_status(&["--privileged-helper", r"\\.\pipe\fan-control-studio-1-ab", "42", "extra"]).code(), Some(2));
    // Well formed, but nobody made that pipe.
    assert_eq!(exit_status(&["--privileged-helper", r"\\.\pipe\fan-control-studio-1-ab", "42"]).code(), Some(1));
}
