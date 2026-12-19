//! The work that needs administrator rights on Windows: everything that
//! starts or stops fan-control, which runs as administrator there.
//!
//! It is described as [`Request`]s, so the same work can run in this process
//! when the process has the rights it needs, or be handed to the
//! administrator helper (`helper`) that has them.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::apply::{self, ApplyOutcome};
use crate::error::{Error, Result};
use crate::install::Installation;
use crate::process;

/// Something only a program with fan-control's rights can do. It names the
/// installation by id, and never carries a command to run: what runs is
/// worked out where the request is performed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Request {
    /// Nothing: whether whoever performs requests is there to answer.
    Ping,
    /// Makes `config` the configuration fan-control uses ([`apply::apply`]).
    Apply { install: String, config: String, start: bool },
    /// Starts fan-control.
    Start { install: String },
    /// Has fan-control write its hardware list.
    WriteHardware { install: String },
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
    pub kind: String,
    pub message: String,
}

impl Response {
    pub fn from_result(result: Result<Value>) -> Self {
        match result {
            Ok(value) => Response::Ok(value),
            Err(error) => Response::Err(RemoteError {
                kind: error.kind().to_string(),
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
        let command = install.launch.as_deref().ok_or_else(|| Error::msg("fan-control was not found"))?;
        process::spawn_detached(command)
    }

    fn write_hardware(&self, install: &Installation) -> Result<()> {
        process::run_and_wait(install, &["--write-hardware"], WRITE_HARDWARE_TIMEOUT)
    }
}

/// Performs `request`, finding its installation with `find`. The result is
/// JSON, as it would come back from another process.
pub fn perform(request: &Request, find: impl Fn(&str) -> Result<Installation>, operations: &impl Operations) -> Result<Value> {
    match request {
        Request::Ping => Ok(Value::Null),
        Request::Apply { install, config, start } => {
            let outcome = operations.apply(&find(install)?, config, *start)?;
            serde_json::to_value(outcome).map_err(|e| Error::msg(format!("Could not encode the result: {e}")))
        }
        Request::Start { install } => operations.start(&find(install)?).map(|()| Value::Null),
        Request::WriteHardware { install } => operations.write_hardware(&find(install)?).map(|()| Value::Null),
    }
}

/// The installation with `id` among `installations`.
pub fn find_in(installations: &[Installation], id: &str) -> Result<Installation> {
    installations
        .iter()
        .find(|i| i.id == id)
        .cloned()
        .ok_or_else(|| Error::msg(format!("No fan-control installation \"{id}\"")))
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::path::PathBuf;

    use super::*;
    use crate::install::InstallKind;

    #[derive(Default)]
    struct Recorder {
        calls: RefCell<Vec<String>>,
    }

    impl Operations for Recorder {
        fn apply(&self, install: &Installation, config: &str, start: bool) -> Result<ApplyOutcome> {
            self.calls.borrow_mut().push(format!("apply {} {config} {start}", install.id));
            Ok(ApplyOutcome { was_running: true, started: true })
        }
        fn start(&self, install: &Installation) -> Result<()> {
            self.calls.borrow_mut().push(format!("start {}", install.id));
            Ok(())
        }
        fn write_hardware(&self, install: &Installation) -> Result<()> {
            self.calls.borrow_mut().push(format!("write-hardware {}", install.id));
            Err(Error::msg("no driver"))
        }
    }

    fn installations() -> Vec<Installation> {
        vec![Installation {
            id: "windows".into(),
            kind: InstallKind::Windows,
            label: "fan-control".into(),
            launch: Some(vec!["C:\\fan-control\\fan-control.exe".into()]),
            config_dir: PathBuf::from("C:\\config"),
            cache_dir: PathBuf::from("C:\\cache"),
            version: None,
            has_settings: true,
        }]
    }

    #[test]
    fn requests_travel_as_small_json_objects() {
        let cases = [
            (Request::Ping, serde_json::json!({ "op": "ping" })),
            (
                Request::Apply { install: "windows".into(), config: "my config".into(), start: true },
                serde_json::json!({ "op": "apply", "install": "windows", "config": "my config", "start": true }),
            ),
            (Request::Start { install: "native".into() }, serde_json::json!({ "op": "start", "install": "native" })),
            (Request::WriteHardware { install: "flatpak".into() }, serde_json::json!({ "op": "writeHardware", "install": "flatpak" })),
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
            serde_json::json!({ "op": "apply", "install": "windows" }),
            serde_json::json!({ "install": "windows" }),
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
    fn performs_each_request_on_its_installation() {
        let installs = installations();
        let find = |id: &str| find_in(&installs, id);
        let recorder = Recorder::default();

        let apply = Request::Apply { install: "windows".into(), config: "quiet".into(), start: false };
        assert_eq!(perform(&apply, find, &recorder).unwrap(), serde_json::json!({ "wasRunning": true, "started": true }));
        assert_eq!(perform(&Request::Start { install: "windows".into() }, find, &recorder).unwrap(), Value::Null);
        let error = perform(&Request::WriteHardware { install: "windows".into() }, find, &recorder).unwrap_err();
        assert_eq!(error.to_string(), "no driver", "a failure comes back as it happened");
        assert_eq!(perform(&Request::Ping, find, &recorder).unwrap(), Value::Null);

        assert_eq!(*recorder.calls.borrow(), ["apply windows quiet false", "start windows", "write-hardware windows"]);
    }

    #[test]
    fn does_nothing_for_an_installation_it_does_not_know() {
        let installs = installations();
        let recorder = Recorder::default();
        let error = perform(&Request::Start { install: "elsewhere".into() }, |id| find_in(&installs, id), &recorder).unwrap_err();
        assert!(error.to_string().contains("elsewhere"), "{error}");
        assert!(recorder.calls.borrow().is_empty());
    }
}
