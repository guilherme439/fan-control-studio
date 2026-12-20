//! The work that needs administrator rights on Windows: everything that
//! starts or stops fan-control, which runs as administrator there.
//!
//! It is described as [`Request`]s, so the same work can run in this process
//! when the process has the rights it needs, or be handed to the
//! administrator helper (`helper`) that has them.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{Error, ErrorKind, Result};
use crate::fan_control::apply::{self, ApplyOutcome};
use crate::fan_control::install::Installation;
use crate::fan_control::process;

/// Something only a program with fan-control's rights can do. It never
/// carries a command to run: whoever performs it finds fan-control itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Request {
    /// Nothing: whether whoever performs requests is there to answer.
    Ping,
    /// Makes `config` the configuration fan-control uses ([`apply::apply`]).
    Apply { config: String, start: bool },
    /// Starts fan-control.
    Start,
    /// Has fan-control write its hardware list.
    WriteHardware,
}

/// The answer to a request, as it travels back: `{"ok": result}` or
/// `{"err": {"kind", "message"}}`, the error as the interface would see it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Response {
    Ok(Value),
    Err(RemoteError),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RemoteError {
    pub kind: ErrorKind,
    pub message: String,
}

impl Response {
    pub fn from_result(result: Result<Value>) -> Self {
        match result {
            Ok(value) => Response::Ok(value),
            Err(error) => Response::Err(RemoteError {
                kind: error.kind(),
                message: error.to_string(),
            }),
        }
    }

    pub fn into_result(self) -> Result<Value> {
        match self {
            Response::Ok(value) => Ok(value),
            Response::Err(RemoteError { kind, message }) => Err(Error::Remote { kind, message }),
        }
    }
}

/// How long fan-control gets to list the hardware.
const WRITE_HARDWARE_TIMEOUT: Duration = Duration::from_secs(90);

/// What performing a request does to programs, behind a trait so the
/// dispatch can be tested without a real fan-control.
pub trait Operations {
    fn apply(&self, install: &Installation, config: &str, start: bool) -> Result<ApplyOutcome>;
    fn start(&self, install: &Installation) -> Result<()>;
    fn write_hardware(&self, install: &Installation) -> Result<()>;
}

/// The operations, done for real, with this process's rights.
pub struct System;

impl Operations for System {
    fn apply(&self, install: &Installation, config: &str, start: bool) -> Result<ApplyOutcome> {
        apply::apply(install, config, start)
    }

    fn start(&self, install: &Installation) -> Result<()> {
        process::spawn_detached(&install.launch)
    }

    fn write_hardware(&self, install: &Installation) -> Result<()> {
        process::run_and_wait(&install.launch, &["--write-hardware"], WRITE_HARDWARE_TIMEOUT)
    }
}

/// Performs `request` on the fan-control `find` finds. The result is JSON, as
/// it would come back from another process.
pub fn perform(request: &Request, find: impl Fn() -> Option<Installation>, operations: &impl Operations) -> Result<Value> {
    let installation = || find().ok_or(Error::FanControlNotFound);
    match request {
        Request::Ping => Ok(Value::Null),
        Request::Apply { config, start } => {
            let outcome = operations.apply(&installation()?, config, *start)?;
            serde_json::to_value(outcome).map_err(|e| Error::msg(format!("Could not encode the result: {e}")))
        }
        Request::Start => operations.start(&installation()?).map(|()| Value::Null),
        Request::WriteHardware => operations.write_hardware(&installation()?).map(|()| Value::Null),
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::path::PathBuf;

    use super::*;
    use crate::fan_control::install::{InstallKind, Launch};

    #[derive(Default)]
    struct Recorder {
        calls: RefCell<Vec<String>>,
    }

    impl Operations for Recorder {
        fn apply(&self, install: &Installation, config: &str, start: bool) -> Result<ApplyOutcome> {
            self.calls.borrow_mut().push(format!("apply {:?} {config} {start}", install.kind));
            Ok(ApplyOutcome { was_running: true, started: true })
        }
        fn start(&self, install: &Installation) -> Result<()> {
            self.calls.borrow_mut().push(format!("start {:?}", install.kind));
            Ok(())
        }
        fn write_hardware(&self, install: &Installation) -> Result<()> {
            self.calls.borrow_mut().push(format!("write-hardware {:?}", install.kind));
            Err(Error::msg("no driver"))
        }
    }

    fn windows_installation() -> Option<Installation> {
        Some(Installation {
            kind: InstallKind::Windows,
            launch: Launch::program("C:\\fan-control\\fan-control.exe"),
            config_dir: PathBuf::from("C:\\config"),
            cache_dir: PathBuf::from("C:\\cache"),
        })
    }

    #[test]
    fn requests_travel_as_small_json_objects() {
        let cases = [
            (Request::Ping, serde_json::json!({ "op": "ping" })),
            (
                Request::Apply { config: "my config".into(), start: true },
                serde_json::json!({ "op": "apply", "config": "my config", "start": true }),
            ),
            (Request::Start, serde_json::json!({ "op": "start" })),
            (Request::WriteHardware, serde_json::json!({ "op": "writeHardware" })),
        ];
        for (request, json) in cases {
            assert_eq!(serde_json::to_value(&request).unwrap(), json);
            assert_eq!(serde_json::from_value::<Request>(json).unwrap(), request);
        }
    }

    #[test]
    fn refuses_requests_it_does_not_know() {
        for unknown in [
            serde_json::json!({ "op": "run", "command": ["cmd.exe"] }),
            serde_json::json!({ "op": "apply", "start": true }),
            serde_json::json!({ "config": "quiet" }),
        ] {
            assert!(serde_json::from_value::<Request>(unknown.clone()).is_err(), "{unknown}");
        }
    }

    #[test]
    fn answers_travel_back_with_the_error_as_the_interface_sees_it() {
        let ok = Response::from_result(Ok(serde_json::json!({ "started": true })));
        assert_eq!(serde_json::to_value(&ok).unwrap(), serde_json::json!({ "ok": { "started": true } }));

        let cancelled = Response::from_result(Err(Error::ElevationCancelled));
        let json = serde_json::to_value(&cancelled).unwrap();
        assert_eq!(json["err"]["kind"], "elevationCancelled");

        let back: Response = serde_json::from_value(json).unwrap();
        let error = back.into_result().unwrap_err();
        assert_eq!(serde_json::to_value(&error).unwrap(), serde_json::to_value(Error::ElevationCancelled).unwrap());
    }

    #[test]
    fn performs_each_request_on_the_fan_control_it_finds() {
        let recorder = Recorder::default();

        let apply = Request::Apply { config: "quiet".into(), start: false };
        let outcome = perform(&apply, windows_installation, &recorder).unwrap();
        assert_eq!(outcome, serde_json::json!({ "wasRunning": true, "started": true }));
        assert_eq!(perform(&Request::Start, windows_installation, &recorder).unwrap(), Value::Null);
        let error = perform(&Request::WriteHardware, windows_installation, &recorder).unwrap_err();
        assert_eq!(error.to_string(), "no driver", "a failure comes back as it happened");
        assert_eq!(perform(&Request::Ping, windows_installation, &recorder).unwrap(), Value::Null);

        assert_eq!(*recorder.calls.borrow(), ["apply Windows quiet false", "start Windows", "write-hardware Windows"]);
    }

    #[test]
    fn does_nothing_when_fan_control_is_not_found() {
        let recorder = Recorder::default();
        let error = perform(&Request::Start, || None, &recorder).unwrap_err();
        assert_eq!(error.to_string(), "fan-control was not found");
        assert!(recorder.calls.borrow().is_empty());
    }
}
