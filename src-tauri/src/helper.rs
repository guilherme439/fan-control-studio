//! The administrator helper, on Windows.
//!
//! fan-control runs as administrator on Windows, so starting it, stopping
//! it and asking it for the hardware list need administrator rights. Running
//! this whole editor as administrator would get them, but Windows keeps an
//! administrator's window apart from the user's other programs: keys typed
//! into it are hidden from them (Print Screen does not reach the Snipping
//! Tool) and files cannot be dragged into it from Explorer. So the window runs
//! with the user's rights, and starts a copy of this program as
//! administrator, through one permission prompt, to do just those three
//! things: the helper.
//!
//! The two talk over a named pipe, one JSON request per line and one answer
//! per line ([`Request`], [`Response`]). The window creates the pipe and
//! starts the helper with the pipe's name and its own process id; the helper
//! connects. Each side checks the other:
//!
//! - The pipe lets in only this user, one connection, and nothing from
//!   another computer. Its name is unguessable, and taking it first fails.
//! - The window accepts the connection only from the process it started.
//! - The helper serves only the process that started it, and connects so that
//!   the window can tell who it is but cannot act with its rights.
//! - A request names an installation. What runs is worked out by the helper
//!   from what it finds itself; it never runs a command it was sent.
//!
//! The helper ends when the window closes the pipe or exits.

use std::ffi::OsStr;
use std::fs::File;
use std::io::{BufRead, BufReader, Write};
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::Value;
use windows_sys::Win32::Foundation::{CloseHandle, ERROR_PIPE_CONNECTED, GetLastError, HANDLE, INVALID_HANDLE_VALUE, LocalFree};
use windows_sys::Win32::Security::Authorization::{ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1};
use windows_sys::Win32::Security::{GetTokenInformation, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER, TokenUser};
use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_DUPLEX, SECURITY_IDENTIFICATION};
use windows_sys::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, GetNamedPipeClientProcessId, GetNamedPipeServerProcessId, PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS,
    PIPE_TYPE_BYTE, PIPE_WAIT,
};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

use crate::elevation::{self, Process};
use crate::error::{Error, Result};
use crate::install;
use crate::privileged::{self, Request, Response};

/// The argument that starts this program as the helper, followed by the
/// pipe's name and the window's process id.
pub const ARG: &str = "--privileged-helper";
const PIPE_PREFIX: &str = r"\\.\pipe\fan-control-studio-";
/// How long the helper gets to connect once the prompt is answered.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
const BUFFER_SIZE: u32 = 64 * 1024;

// The helper's side.

/// Runs this process as the helper if it was started as one, and returns
/// the code to exit with: 0 when the window closed the pipe, 1 on a failure,
/// 2 for arguments it was not started with.
pub fn run_if_asked() -> Option<i32> {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) != Some(ARG) {
        return None;
    }
    let code = match (args.get(2), args.get(3).and_then(|pid| pid.parse::<u32>().ok())) {
        (Some(pipe), Some(window)) if args.len() == 4 && is_helper_pipe(pipe) => {
            let perform = |request: &Request| {
                privileged::perform(request, |id| privileged::find_in(&install::detect(), id), &privileged::System)
            };
            match serve(pipe, window, perform) {
                Ok(()) => 0,
                Err(_) => 1,
            }
        }
        _ => 2,
    };
    Some(code)
}

/// Connects to the window's pipe and performs what it asks, one request at a
/// time, until it closes the pipe.
pub fn serve(pipe: &str, window: u32, perform: impl Fn(&Request) -> Result<Value>) -> Result<()> {
    let file = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        // The window may learn who connected, but not act as them.
        .security_qos_flags(SECURITY_IDENTIFICATION)
        .open(pipe)
        .map_err(|e| Error::io("Could not reach Fan Control Studio", e))?;
    let owner = pipe_process(&file, Side::Server)?;
    if owner != window {
        return Err(Error::msg(format!("The pipe belongs to process {owner}, not to Fan Control Studio ({window})")));
    }

    let mut pipe = BufReader::new(file);
    let mut line = String::new();
    loop {
        line.clear();
        match pipe.read_line(&mut line) {
            Ok(0) => return Ok(()),
            Ok(_) => {}
            // The window closed it, or exited.
            Err(e) if e.kind() == std::io::ErrorKind::BrokenPipe => return Ok(()),
            Err(e) => return Err(Error::io("Could not read from Fan Control Studio", e)),
        }
        let result = serde_json::from_str::<Request>(&line)
            .map_err(|e| Error::msg(format!("The administrator helper did not understand the request: {e}")))
            .and_then(|request| perform(&request));
        let mut answer = serde_json::to_string(&Response::from_result(result)).map_err(|e| Error::msg(format!("Could not encode an answer: {e}")))?;
        answer.push('\n');
        let writer = pipe.get_mut();
        writer
            .write_all(answer.as_bytes())
            .and_then(|()| writer.flush())
            .map_err(|e| Error::io("Could not answer Fan Control Studio", e))?;
    }
}

/// Whether `name` is a pipe this program creates: anything else, the helper
/// does not connect to.
fn is_helper_pipe(name: &str) -> bool {
    name.strip_prefix(PIPE_PREFIX)
        .is_some_and(|rest| !rest.is_empty() && rest.len() <= 64 && rest.chars().all(|c| c.is_ascii_hexdigit() || c == '-'))
}

// The window's side.

/// Starts a helper with the given arguments, and returns its process: as
/// administrator through the permission prompt, or, in tests, plainly.
pub type Starter = dyn Fn(&[String], Option<isize>) -> Result<Process> + Send + Sync;

/// The helper, as the window sees it: started at launch or when first
/// needed, and started again (with another prompt) if it has gone.
pub struct Helper {
    connection: Mutex<Option<Connection>>,
    start: Box<Starter>,
}

impl Default for Helper {
    fn default() -> Self {
        Helper::with_starter(|args, owner| {
            let program = std::env::current_exe().map_err(|e| Error::io("Could not find Fan Control Studio's program file", e))?;
            elevation::start_elevated(&program.to_string_lossy(), args, owner)
        })
    }
}

impl Helper {
    pub fn with_starter(start: impl Fn(&[String], Option<isize>) -> Result<Process> + Send + Sync + 'static) -> Self {
        Helper {
            connection: Mutex::new(None),
            start: Box::new(start),
        }
    }

    /// Starts the helper unless it is running. `owner` is the window the
    /// permission prompt belongs to.
    pub fn start(&self, owner: Option<isize>) -> Result<()> {
        let mut connection = self.connection.lock().unwrap();
        if connection.is_none() {
            *connection = Some(Connection::open(&self.start, owner)?);
        }
        Ok(())
    }

    /// Whether the helper is running. Waits for a start under way.
    pub fn is_running(&self) -> bool {
        self.connection.lock().unwrap().is_some()
    }

    /// Has the helper perform `request`, starting it first if need be.
    pub fn run(&self, request: &Request, owner: Option<isize>) -> Result<Value> {
        let mut connection = self.connection.lock().unwrap();
        if connection.is_none() {
            *connection = Some(Connection::open(&self.start, owner)?);
        }
        match connection.as_mut().map(|c| c.request(request)) {
            Some(Ok(response)) => response.into_result(),
            Some(Err(e)) => {
                *connection = None;
                Err(Error::msg(format!("The administrator helper stopped answering ({e}). Try again.")))
            }
            None => unreachable!("connected just above"),
        }
    }
}

struct Connection {
    pipe: BufReader<File>,
    /// Kept open so the helper's process id stays its own.
    _helper: Option<Arc<Process>>,
}

impl Connection {
    fn open(start: &Starter, owner: Option<isize>) -> Result<Connection> {
        let name = new_pipe_name();
        let server = create_pipe(&name)?;
        let args = [ARG.to_string(), name.clone(), std::process::id().to_string()];
        let helper = Arc::new(start(&args, owner)?);
        let file = accept(server, &name, helper.clone(), CONNECT_TIMEOUT)?;
        Ok(Connection {
            pipe: BufReader::new(file),
            _helper: Some(helper),
        })
    }

    fn request(&mut self, request: &Request) -> std::io::Result<Response> {
        let mut line = serde_json::to_string(request)?;
        line.push('\n');
        let writer = self.pipe.get_mut();
        writer.write_all(line.as_bytes())?;
        writer.flush()?;
        let mut answer = String::new();
        if self.pipe.read_line(&mut answer)? == 0 {
            return Err(std::io::Error::new(std::io::ErrorKind::UnexpectedEof, "the helper closed the channel"));
        }
        Ok(serde_json::from_str(&answer)?)
    }
}

/// A pipe name no other program can guess.
fn new_pipe_name() -> String {
    use std::hash::{BuildHasher, RandomState};
    let pid = std::process::id();
    let a = RandomState::new().hash_one((pid, std::time::SystemTime::now()));
    let b = RandomState::new().hash_one(a);
    format!("{PIPE_PREFIX}{pid}-{a:016x}{b:016x}")
}

/// Creates the pipe: one connection, only from this user, only from this
/// computer, and only if no other program made one with the name first.
fn create_pipe(name: &str) -> Result<OwnedHandle> {
    let failed = |e| Error::io("Could not open a channel for the administrator helper", e);
    let descriptor = SecurityDescriptor::from_sddl(&format!("D:P(A;;GA;;;{})", current_user_sid().map_err(failed)?)).map_err(failed)?;
    let attributes = SECURITY_ATTRIBUTES {
        nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: descriptor.0,
        bInheritHandle: 0,
    };
    let wide_name = wide(name);
    let handle = unsafe {
        CreateNamedPipeW(
            wide_name.as_ptr(),
            PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
            1,
            BUFFER_SIZE,
            BUFFER_SIZE,
            0,
            &attributes,
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        return Err(failed(std::io::Error::last_os_error()));
    }
    Ok(unsafe { OwnedHandle::from_raw_handle(handle as _) })
}

/// Waits for `helper` to connect to the pipe, and makes sure it was the
/// helper. A helper that exits, or does not connect in time, ends the wait.
fn accept(server: OwnedHandle, name: &str, helper: Arc<Process>, timeout: Duration) -> Result<File> {
    let connected = Arc::new(AtomicBool::new(false));
    {
        let (connected, name, helper) = (connected.clone(), name.to_string(), helper.clone());
        std::thread::spawn(move || {
            helper.wait(timeout);
            if !connected.load(Ordering::SeqCst) {
                // Nobody came: connect from here, so the wait below ends,
                // and the connection is refused as not the helper's.
                let _ = std::fs::OpenOptions::new().read(true).write(true).open(&name);
            }
        });
    }
    let ok = unsafe { ConnectNamedPipe(server.as_raw_handle() as HANDLE, std::ptr::null_mut()) != 0 || GetLastError() == ERROR_PIPE_CONNECTED };
    let error = std::io::Error::last_os_error();
    connected.store(true, Ordering::SeqCst);
    if !ok {
        return Err(Error::io("The administrator helper could not connect", error));
    }
    let file = File::from(server);
    if pipe_process(&file, Side::Client)? != helper.id() {
        return Err(Error::msg("The administrator helper did not start"));
    }
    Ok(file)
}

enum Side {
    Client,
    Server,
}

/// The process at one end of a connected pipe.
fn pipe_process(pipe: &File, side: Side) -> Result<u32> {
    let handle = pipe.as_raw_handle() as HANDLE;
    let mut pid = 0u32;
    let ok = unsafe {
        match side {
            Side::Client => GetNamedPipeClientProcessId(handle, &mut pid),
            Side::Server => GetNamedPipeServerProcessId(handle, &mut pid),
        }
    };
    if ok == 0 {
        return Err(Error::io("Could not tell which program is at the other end of the channel", std::io::Error::last_os_error()));
    }
    Ok(pid)
}

/// The user this program runs as, as a SID string (`S-1-5-21-…`).
fn current_user_sid() -> std::io::Result<String> {
    unsafe {
        let mut token: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return Err(std::io::Error::last_os_error());
        }
        let mut size = 0u32;
        GetTokenInformation(token, TokenUser, std::ptr::null_mut(), 0, &mut size);
        // u64s, so the TOKEN_USER in it is aligned.
        let mut buffer = vec![0u64; (size as usize).div_ceil(8)];
        let ok = GetTokenInformation(token, TokenUser, buffer.as_mut_ptr() as *mut _, size, &mut size);
        let error = std::io::Error::last_os_error();
        CloseHandle(token);
        if ok == 0 {
            return Err(error);
        }
        let user = &*(buffer.as_ptr() as *const TOKEN_USER);
        let mut text: *mut u16 = std::ptr::null_mut();
        if ConvertSidToStringSidW(user.User.Sid, &mut text) == 0 {
            return Err(std::io::Error::last_os_error());
        }
        let len = (0..).take_while(|&i| *text.add(i) != 0).count();
        let sid = String::from_utf16_lossy(std::slice::from_raw_parts(text, len));
        LocalFree(text as _);
        Ok(sid)
    }
}

/// A security descriptor made from its text form, freed when dropped.
struct SecurityDescriptor(PSECURITY_DESCRIPTOR);

impl SecurityDescriptor {
    fn from_sddl(sddl: &str) -> std::io::Result<Self> {
        let text = wide(sddl);
        let mut descriptor: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        let ok = unsafe { ConvertStringSecurityDescriptorToSecurityDescriptorW(text.as_ptr(), SDDL_REVISION_1, &mut descriptor, std::ptr::null_mut()) };
        if ok == 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(SecurityDescriptor(descriptor))
    }
}

impl Drop for SecurityDescriptor {
    fn drop(&mut self) {
        unsafe {
            LocalFree(self.0 as _);
        }
    }
}

fn wide(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
}

#[cfg(test)]
mod tests {
    use std::os::windows::io::IntoRawHandle;
    use std::process::{Command, Stdio};
    use std::time::Instant;

    use super::*;

    fn process_of(child: std::process::Child) -> Process {
        unsafe { Process::from_raw(child.into_raw_handle() as HANDLE) }
    }

    /// A stand-in for a helper that is running but never connects.
    fn idle_process() -> Process {
        process_of(
            Command::new("ping")
                .args(["-n", "6", "127.0.0.1"])
                .stdout(Stdio::null())
                .spawn()
                .unwrap(),
        )
    }

    /// The window's end of a fresh pipe, with `serve` running against it in
    /// this same process, as the helper would.
    fn served_pipe(perform: impl Fn(&Request) -> Result<Value> + Send + 'static) -> (Connection, std::thread::JoinHandle<Result<()>>) {
        let name = new_pipe_name();
        let server = create_pipe(&name).unwrap();
        let helper = {
            let name = name.clone();
            std::thread::spawn(move || serve(&name, std::process::id(), perform))
        };
        let ok = unsafe { ConnectNamedPipe(server.as_raw_handle() as HANDLE, std::ptr::null_mut()) != 0 || GetLastError() == ERROR_PIPE_CONNECTED };
        assert!(ok);
        let file = File::from(server);
        assert_eq!(pipe_process(&file, Side::Client).unwrap(), std::process::id());
        (Connection { pipe: BufReader::new(file), _helper: None }, helper)
    }

    #[test]
    fn a_helper_performs_what_the_window_asks_and_ends_when_it_closes() {
        let (mut window, helper) = served_pipe(|request| match request {
            Request::Ping => Ok(Value::Null),
            Request::Start { install } => Ok(serde_json::json!({ "started": install })),
            _ => Err(Error::Conflict("quiet".into())),
        });

        assert_eq!(window.request(&Request::Ping).unwrap().into_result().unwrap(), Value::Null);
        let started = window.request(&Request::Start { install: "windows".into() }).unwrap();
        assert_eq!(started.into_result().unwrap(), serde_json::json!({ "started": "windows" }));
        let error = window
            .request(&Request::WriteHardware { install: "windows".into() })
            .unwrap()
            .into_result()
            .unwrap_err();
        assert_eq!(error.kind(), "conflict", "the failure keeps its kind across the pipe");

        drop(window);
        assert!(helper.join().unwrap().is_ok(), "a closed pipe ends the helper cleanly");
    }

    #[test]
    fn a_helper_answers_what_it_does_not_understand_and_carries_on() {
        let (mut window, _helper) = served_pipe(|_| Ok(Value::Null));
        let writer = window.pipe.get_mut();
        writer.write_all(b"{\"op\":\"run\",\"command\":[\"cmd.exe\"]}\n").unwrap();
        let mut answer = String::new();
        window.pipe.read_line(&mut answer).unwrap();
        let error = serde_json::from_str::<Response>(&answer).unwrap().into_result().unwrap_err();
        assert!(error.to_string().contains("did not understand"), "{error}");

        assert_eq!(window.request(&Request::Ping).unwrap().into_result().unwrap(), Value::Null);
    }

    #[test]
    fn a_helper_refuses_a_pipe_another_program_opened() {
        let name = new_pipe_name();
        let _server = create_pipe(&name).unwrap();
        let performed = Arc::new(AtomicBool::new(false));
        let flag = performed.clone();
        let result = serve(&name, std::process::id() + 1, move |_| {
            flag.store(true, Ordering::SeqCst);
            Ok(Value::Null)
        });
        assert!(result.unwrap_err().to_string().contains("not to Fan Control Studio"));
        assert!(!performed.load(Ordering::SeqCst));
    }

    #[test]
    fn the_window_refuses_a_connection_from_any_program_but_its_helper() {
        let name = new_pipe_name();
        let server = create_pipe(&name).unwrap();
        let helper = Arc::new(idle_process());
        let waiting = {
            let name = name.clone();
            std::thread::spawn(move || accept(server, &name, helper, Duration::from_secs(20)))
        };
        std::thread::sleep(Duration::from_millis(300));
        // Another program of this user gets in before the helper.
        let intruder = process_of(Command::new("cmd").args(["/C", &format!("echo x> {name}")]).spawn().unwrap());

        let error = waiting.join().unwrap().unwrap_err().to_string();
        assert!(error == "The administrator helper did not start" || error.contains("could not connect"), "{error}");
        intruder.wait(Duration::from_secs(5));
    }

    #[test]
    fn the_window_stops_waiting_for_a_helper_that_exits_without_connecting() {
        let name = new_pipe_name();
        let server = create_pipe(&name).unwrap();
        let helper = Arc::new(process_of(Command::new("cmd").args(["/C", "exit 1"]).spawn().unwrap()));
        let started = Instant::now();

        assert!(accept(server, &name, helper, Duration::from_secs(20)).is_err());
        assert!(started.elapsed() < Duration::from_secs(10), "took {:?}", started.elapsed());
    }

    #[test]
    fn the_window_stops_waiting_for_a_helper_that_never_connects() {
        let name = new_pipe_name();
        let server = create_pipe(&name).unwrap();
        let started = Instant::now();
        assert!(accept(server, &name, Arc::new(idle_process()), Duration::from_millis(500)).is_err());
        assert!(started.elapsed() < Duration::from_secs(10), "took {:?}", started.elapsed());
    }

    #[test]
    fn a_pipe_name_cannot_be_taken_twice() {
        let name = new_pipe_name();
        let _first = create_pipe(&name).unwrap();
        assert!(create_pipe(&name).is_err(), "a program that made the pipe first is not talked to");
        assert_ne!(new_pipe_name(), new_pipe_name());
    }

    #[test]
    fn serves_only_pipes_of_its_own_making() {
        assert!(is_helper_pipe(&new_pipe_name()));
        for other in [
            r"\\.\pipe\other",
            r"\\.\pipe\fan-control-studio-",
            r"\\.\pipe\fan-control-studio-12-ab\..\..\other",
            r"\\server\pipe\fan-control-studio-12-ab",
            r"\\.\pipe\fan-control-studio-12-ab cd",
            "C:\\Windows\\System32\\cmd.exe",
        ] {
            assert!(!is_helper_pipe(other), "{other}");
        }
    }
}
