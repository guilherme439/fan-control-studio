//! Administrator rights on Windows.
//!
//! fan-control runs as administrator (its manifest asks for the highest
//! rights available), so starting it, asking it for the hardware list or
//! stopping it needs them too. A release build of this editor asks once, at
//! launch, through its own manifest; everything it starts inherits the rights
//! and nothing prompts again. A development build runs without them and asks
//! per action, through [`run_elevated`].
//!
//! Linux needs none of this: fan-control runs as the user there.

#[cfg(windows)]
pub use windows_impl::*;

#[cfg(not(windows))]
pub fn is_elevated() -> bool {
    // Only Windows has a split between the user's rights and administrator
    // rights that a prompt bridges; on Linux nothing here asks for root.
    true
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
    use windows_sys::Win32::Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation};
    use windows_sys::Win32::System::Com::{COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx};
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetExitCodeProcess, OpenProcessToken, TerminateProcess, WaitForSingleObject};
    use windows_sys::Win32::UI::Shell::{SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW};
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE;

    use crate::error::{Error, Result};

    pub fn is_elevated() -> bool {
        unsafe {
            let mut token: HANDLE = std::ptr::null_mut();
            if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
                return false;
            }
            let mut elevation = TOKEN_ELEVATION { TokenIsElevated: 0 };
            let mut size = 0u32;
            let ok = GetTokenInformation(
                token,
                TokenElevation,
                &mut elevation as *mut TOKEN_ELEVATION as *mut _,
                std::mem::size_of::<TOKEN_ELEVATION>() as u32,
                &mut size,
            );
            CloseHandle(token);
            ok != 0 && elevation.TokenIsElevated != 0
        }
    }

    /// Runs `program` as administrator through the system's permission
    /// prompt, owned by `owner` so the prompt comes to the front.
    ///
    /// With `wait`, waits that long for it to finish and returns its exit
    /// code, terminating it if it takes longer. Without, returns once it has
    /// started.
    pub fn run_elevated(program: &str, args: &[String], owner: Option<isize>, wait: Option<Duration>) -> Result<Option<u32>> {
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
            let process = info.hProcess;
            if process.is_null() {
                return Ok(None);
            }
            let Some(wait) = wait else {
                CloseHandle(process);
                return Ok(None);
            };
            let millis = wait.as_millis().min(u32::MAX as u128 - 1) as u32;
            if WaitForSingleObject(process, millis) != WAIT_OBJECT_0 {
                TerminateProcess(process, 1);
                CloseHandle(process);
                return Err(Error::msg(format!("{program} did not finish within {} seconds", wait.as_secs())));
            }
            let mut code = 0u32;
            GetExitCodeProcess(process, &mut code);
            CloseHandle(process);
            Ok(Some(code))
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
