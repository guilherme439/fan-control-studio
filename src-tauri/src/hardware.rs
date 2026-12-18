//! The hardware fan-control sees, as fan-control itself lists it.
//!
//! `fan-control --write-hardware` writes `hardware.toml` into its
//! configuration folder: every fan output, fan speed sensor and temperature
//! sensor, with the name and id its configurations use. This editor never
//! reads a sensor; this list is how it knows what there is to choose from.

use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::install::Installation;
use crate::process;
use crate::store::modified_ms;

pub const FILE_NAME: &str = "hardware.toml";

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Hardware {
    #[serde(default, rename = "Control")]
    pub controls: Vec<HardwareItem>,
    #[serde(default, rename = "Fan")]
    pub fans: Vec<HardwareItem>,
    #[serde(default, rename = "Temp")]
    pub temps: Vec<HardwareItem>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HardwareItem {
    pub name: String,
    pub id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareList {
    #[serde(flatten)]
    pub hardware: Hardware,
    /// When fan-control wrote it, in milliseconds since the epoch.
    pub written: Option<u64>,
}

/// The list fan-control last wrote, if it has written one.
pub fn read(config_dir: &Path) -> Result<Option<HardwareList>> {
    let path = config_dir.join(FILE_NAME);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(Error::io(format!("Could not read {}", path.display()), e)),
    };
    let hardware = toml::from_str(&text).map_err(|e| Error::Parse {
        file: FILE_NAME.to_string(),
        message: e.to_string(),
    })?;
    Ok(Some(HardwareList {
        hardware,
        written: modified_ms(&path),
    }))
}

/// Asks fan-control to list the hardware again, and reads the new list.
///
/// This runs beside a fan-control that is already running without
/// disturbing it: `--write-hardware` lists and exits before fan-control
/// takes its single-instance lock.
pub fn refresh(install: &Installation, owner: Option<isize>) -> Result<HardwareList> {
    let before = modified_ms(&install.config_dir.join(FILE_NAME));
    process::run_and_wait(install, &["--write-hardware"], owner, Duration::from_secs(90))?;
    let list = read(&install.config_dir)?
        .ok_or_else(|| Error::msg("fan-control finished without writing its hardware list"))?;
    if before.is_some() && list.written == before {
        return Err(Error::msg("fan-control finished without updating its hardware list"));
    }
    Ok(list)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// As fan-control 26.01 writes it on Windows (shortened).
    const WRITTEN_BY_FAN_CONTROL: &str = r#"[[Control]]
name = "CPU Fan"
id = "/lpc/nct6687d/0/control/0"

[[Control]]
name = "GPU Fan"
id = "/gpu-amd/5/control/0"

[[Fan]]
name = "CPU Fan"
id = "/lpc/nct6687d/0/fan/0"

[[Temp]]
name = "Core (Tctl/Tdie)"
id = "/amdcpu/0/temperature/2"

[[Temp]]
name = "Temperature"
id = "/ssd/1/temperature/0"

[[Temp]]
name = "Temperature"
id = "/ssd/0/temperature/0"
"#;

    #[test]
    fn reads_the_list_fan_control_writes() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(FILE_NAME), WRITTEN_BY_FAN_CONTROL).unwrap();
        let list = read(dir.path()).unwrap().unwrap();
        assert_eq!(list.hardware.controls.len(), 2);
        assert_eq!(list.hardware.fans[0].id, "/lpc/nct6687d/0/fan/0");
        assert_eq!(list.hardware.temps.len(), 3, "names repeat; ids do not");
        assert!(list.written.is_some());
    }

    #[test]
    fn no_list_yet_is_not_an_error() {
        let dir = tempfile::tempdir().unwrap();
        assert!(read(dir.path()).unwrap().is_none());
    }

    #[test]
    fn reaches_the_interface_with_fan_controls_key_names() {
        let hardware: Hardware = toml::from_str(WRITTEN_BY_FAN_CONTROL).unwrap();
        let json = serde_json::to_string(&HardwareList { hardware, written: Some(1) }).unwrap();
        assert!(json.contains("\"Control\":[") && json.contains("\"Temp\":[") && json.contains("\"written\":1"), "{json}");
    }
}
