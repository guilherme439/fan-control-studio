//! Administrator rights on Windows.
//!
//! fan-control runs as administrator (its manifest asks for the highest
//! rights available), so starting it, asking it for the hardware list or
//! stopping it needs them too. This editor's window runs with the user's
//! rights; for an administrator's account it starts a helper with
//! [`start_elevated`], through one permission prompt (see `helper`).
//!
//! Linux needs none of this: fan-control runs as the user there.

#[cfg(windows)]
pub use windows_impl::*;

/// What rights this program runs with, and whether a prompt can raise them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rights {
    /// All it will get: a standard account (whose fan-control runs with the
    /// same rights), or a program already running as administrator.
    Full,
    /// An administrator's account running with a user's rights, as Windows
    /// starts programs: the permission prompt raises them without a password.
    Limited,
}

/// Only Windows has a split between the user's rights and administrator
/// rights that a prompt bridges; on Linux nothing here asks for root.
#[cfg(not(windows))]
pub fn rights() -> Rights {
    Rights::Full
}

/// Joins arguments into one Windows command line, quoting as the C runtime
/// parses it (the rules `CommandLineToArgvW` follows).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn join_command_line(args: &[String]) -> String {
    args.iter().map(|a| quote_argument(a)).collect::<Vec<_>>().join(" ")
}

fn quote_argument(arg: &str) -> String {
    if !arg.is_empty() && !arg.contains([' ', '\t', '\n', '\u{b}', '"']) {
        return arg.to_string();
    }
    let mut quoted = String::from('"');
    let mut backslashes = 0;
    for c in arg.chars() {
        match c {
            '\\' => backslashes += 1,
            '"' => {
                quoted.push_str(&"\\".repeat(backslashes * 2 + 1));
                quoted.push('"');
                backslashes = 0;
            }
            _ => {
                quoted.push_str(&"\\".repeat(backslashes));
                quoted.push(c);
                backslashes = 0;
            }
        }
    }
    quoted.push_str(&"\\".repeat(backslashes * 2));
    quoted.push('"');
    quoted
}

#[cfg(windows)]
mod windows_impl {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::time::Duration;

    use windows_sys::Win32::Foundation::{CloseHandle, ERROR_CANCELLED, GetLastError, HANDLE, HWND, WAIT_OBJECT_0};
    use windows_sys::Win32::Security::{
        GetTokenInformation, TOKEN_ELEVATION_TYPE, TOKEN_QUERY, TokenElevationType, TokenElevationTypeLimited,
    };
    use windows_sys::Win32::System::Com::{COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx};
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetProcessId, OpenProcessToken, WaitForSingleObject};
    use windows_sys::Win32::UI::Shell::{SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW};
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE;

    use super::Rights;
    use crate::error::{Error, Result};

    /// Whether a permission prompt could raise this program's rights: only
    /// for an administrator's account, where Windows runs programs with a
    /// user's rights until one asks for more.
    pub fn rights() -> Rights {
        unsafe {
            let mut token: HANDLE = std::ptr::null_mut();
            if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
                return Rights::Full;
            }
            let mut kind: TOKEN_ELEVATION_TYPE = 0;
            let mut size = 0u32;
            let ok = GetTokenInformation(
                token,
                TokenElevationType,
                &mut kind as *mut TOKEN_ELEVATION_TYPE as *mut _,
                std::mem::size_of::<TOKEN_ELEVATION_TYPE>() as u32,
                &mut size,
            );
            CloseHandle(token);
            if ok != 0 && kind == TokenElevationTypeLimited { Rights::Limited } else { Rights::Full }
        }
    }

    /// A process this program started, until it is dropped.
    #[derive(Debug)]
    pub struct Process(HANDLE);

    // A process handle may be used from any thread.
    unsafe impl Send for Process {}
    unsafe impl Sync for Process {}

    impl Process {
        pub fn id(&self) -> u32 {
            unsafe { GetProcessId(self.0) }
        }

        /// Waits up to `timeout` for it to exit; whether it has.
        pub fn wait(&self, timeout: Duration) -> bool {
            let millis = timeout.as_millis().min(u32::MAX as u128 - 1) as u32;
            unsafe { WaitForSingleObject(self.0, millis) == WAIT_OBJECT_0 }
        }

        /// Takes a process handle this program owns.
        ///
        /// # Safety
        /// `handle` must be an open process handle that nothing else closes.
        pub unsafe fn from_raw(handle: HANDLE) -> Self {
            Process(handle)
        }
    }

    impl Drop for Process {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }

    /// Starts `program` as administrator through the system's permission
    /// prompt, owned by `owner` so the prompt comes to the front, and returns
    /// once it has started.
    pub fn start_elevated(program: &str, args: &[String], owner: Option<isize>) -> Result<Process> {
        let verb = wide("runas");
        let file = wide(program);
        let parameters = wide(&super::join_command_line(args));

        unsafe {
            // The shell may hand the request to COM; it wants an apartment.
            CoInitializeEx(std::ptr::null(), (COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) as u32);

            let mut info: SHELLEXECUTEINFOW = std::mem::zeroed();
            info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
            info.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC;
            info.hwnd = owner.unwrap_or(0) as HWND;
            info.lpVerb = verb.as_ptr();
            info.lpFile = file.as_ptr();
            info.lpParameters = parameters.as_ptr();
            info.nShow = SW_HIDE;

            if ShellExecuteExW(&mut info) == 0 {
                let code = GetLastError();
                return Err(if code == ERROR_CANCELLED {
                    Error::ElevationCancelled
                } else {
                    Error::io(format!("Could not start {program} as administrator"), std::io::Error::from_raw_os_error(code as i32))
                });
            }
            if info.hProcess.is_null() {
                return Err(Error::msg(format!("{program} was started as administrator, but Windows gave no way to follow it")));
            }
            Ok(Process(info.hProcess))
        }
    }

    fn wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn quoted(args: &[&str]) -> String {
        join_command_line(&args.iter().map(|s| s.to_string()).collect::<Vec<_>>())
    }

    #[test]
    fn quotes_arguments_the_way_windows_splits_them() {
        assert_eq!(quoted(&["--write-hardware"]), "--write-hardware");
        assert_eq!(quoted(&["-c", "my config"]), "-c \"my config\"");
        assert_eq!(quoted(&[""]), "\"\"");
        assert_eq!(quoted(&["say \"hi\""]), "\"say \\\"hi\\\"\"");
        assert_eq!(quoted(&["C:\\dir with space\\"]), "\"C:\\dir with space\\\\\"");
        assert_eq!(quoted(&["C:\\plain\\path"]), "C:\\plain\\path");
    }

    /// The real test of the quoting: Windows' own parser splits the joined
    /// line back into exactly the arguments given.
    #[cfg(windows)]
    #[test]
    fn windows_splits_the_joined_line_back_into_the_same_arguments() {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Foundation::LocalFree;
        use windows_sys::Win32::UI::Shell::CommandLineToArgvW;

        fn split(line: &str) -> Vec<String> {
            let wide: Vec<u16> = std::ffi::OsStr::new(line).encode_wide().chain(Some(0)).collect();
            let mut count = 0;
            unsafe {
                let argv = CommandLineToArgvW(wide.as_ptr(), &mut count);
                assert!(!argv.is_null());
                let args = (0..count as usize)
                    .map(|i| {
                        let arg = *argv.add(i);
                        let len = (0..).take_while(|&j| *arg.add(j) != 0).count();
                        String::from_utf16_lossy(std::slice::from_raw_parts(arg, len))
                    })
                    .collect();
                LocalFree(argv as _);
                args
            }
        }

        let args: Vec<String> = [
            "--config",
            "my config",
            "",
            "say \"hi\"",
            "C:\\dir with space\\",
            "C:\\plain\\path\\",
            "\\\\server\\share",
            "back\\\"quote",
            "two\\\\\"quotes\"",
            "tab\there",
            "trailing space ",
            "ünïcödé 風扇",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        // The first word of a command line is the program, which Windows
        // splits by other rules; put a plain one there.
        let line = format!("program {}", join_command_line(&args));
        assert_eq!(split(&line)[1..], args[..], "{line}");
    }
}
