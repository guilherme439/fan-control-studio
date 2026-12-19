//! fan-control's `settings.toml`: which configuration it loads, and whether
//! it is set to leave every fan alone.
//!
//! This editor reads a few keys and writes one, `current_config`, editing the
//! file in place so every other setting, and any this editor does not know,
//! stays as fan-control wrote it.

use std::path::Path;

use serde::Serialize;
use toml_edit::{DocumentMut, value};

use crate::error::{Error, Result};

pub const FILE_NAME: &str = "settings.toml";

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub exists: bool,
    /// The configuration fan-control loads at startup.
    pub current_config: Option<String>,
    /// fan-control's "Disable all controls": it drives no fan at all.
    pub inactive: bool,
    /// How often fan-control updates, in milliseconds.
    pub update_delay: Option<i64>,
}

pub fn read(config_dir: &Path) -> Result<Settings> {
    let path = config_dir.join(FILE_NAME);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Settings::default()),
        Err(e) => return Err(Error::io(format!("Could not read {}", path.display()), e)),
    };
    let doc = parse(&text)?;
    Ok(Settings {
        exists: true,
        current_config: doc.get("current_config").and_then(|v| v.as_str()).map(str::to_string),
        inactive: doc.get("inactive").and_then(|v| v.as_bool()).unwrap_or(false),
        update_delay: doc.get("update_delay").and_then(|v| v.as_integer()),
    })
}

/// Makes `name` the configuration fan-control loads at its next start.
pub fn set_current_config(config_dir: &Path, name: Option<&str>) -> Result<()> {
    let path = config_dir.join(FILE_NAME);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(Error::io(format!("Could not read {}", path.display()), e)),
    };
    let mut doc = parse(&text)?;
    match name {
        Some(name) => doc["current_config"] = value(name),
        None => {
            doc.remove("current_config");
        }
    }
    crate::store::write_atomically(&path, doc.to_string().as_bytes())
}

fn parse(text: &str) -> Result<DocumentMut> {
    text.parse::<DocumentMut>().map_err(|e| Error::Parse {
        file: FILE_NAME.to_string(),
        message: e.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const WRITTEN_BY_FAN_CONTROL: &str = "theme = \"Dark\"\nupdate_delay = 1500\ncurrent_config = \"my config\"\nstart_at_login = true\ninactive = false\nstart_minimized = true\n";

    #[test]
    fn reads_the_keys_it_needs() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(FILE_NAME), WRITTEN_BY_FAN_CONTROL).unwrap();
        let settings = read(dir.path()).unwrap();
        assert!(settings.exists);
        assert_eq!(settings.current_config.as_deref(), Some("my config"));
        assert!(!settings.inactive);
        assert_eq!(settings.update_delay, Some(1500));
    }

    #[test]
    fn a_missing_file_means_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let settings = read(dir.path()).unwrap();
        assert!(!settings.exists);
        assert_eq!(settings.current_config, None);
    }

    #[test]
    fn changes_only_the_current_configuration() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(FILE_NAME), WRITTEN_BY_FAN_CONTROL).unwrap();
        set_current_config(dir.path(), Some("quiet")).unwrap();
        let text = std::fs::read_to_string(dir.path().join(FILE_NAME)).unwrap();
        assert_eq!(text, WRITTEN_BY_FAN_CONTROL.replace("my config", "quiet"));
    }

    #[test]
    fn creates_the_file_when_fan_control_has_not_yet() {
        let dir = tempfile::tempdir().unwrap();
        set_current_config(dir.path(), Some("quiet")).unwrap();
        assert_eq!(read(dir.path()).unwrap().current_config.as_deref(), Some("quiet"));
    }

    #[test]
    fn clears_the_current_configuration() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(FILE_NAME), WRITTEN_BY_FAN_CONTROL).unwrap();
        set_current_config(dir.path(), None).unwrap();
        let settings = read(dir.path()).unwrap();
        assert_eq!(settings.current_config, None);
        assert_eq!(settings.update_delay, Some(1500));
    }

    #[test]
    fn keeps_comments_and_settings_it_does_not_know() {
        let dir = tempfile::tempdir().unwrap();
        let by_hand = "# tuned by hand\ntheme = \"Light\"  # not the default\nfuture_setting = [1, 2]\n\n[window]\nwidth = 800\n";
        std::fs::write(dir.path().join(FILE_NAME), by_hand).unwrap();

        set_current_config(dir.path(), Some("é night")).unwrap();

        let text = std::fs::read_to_string(dir.path().join(FILE_NAME)).unwrap();
        assert!(text.starts_with("# tuned by hand\ntheme = \"Light\"  # not the default\nfuture_setting = [1, 2]\n"), "{text}");
        assert!(text.contains("[window]\nwidth = 800\n"), "{text}");
        let doc: toml::Table = toml::from_str(&text).unwrap();
        assert_eq!(doc["current_config"].as_str(), Some("é night"), "a top-level key, not one inside [window]: {text}");
    }

    #[test]
    fn leaves_a_damaged_settings_file_as_it_is() {
        let dir = tempfile::tempdir().unwrap();
        let damaged = "theme = \"Dark\"\ncurrent_config = \"quiet\n";
        std::fs::write(dir.path().join(FILE_NAME), damaged).unwrap();

        let error = set_current_config(dir.path(), Some("night")).unwrap_err();
        assert!(matches!(&error, Error::Parse { file, .. } if file == FILE_NAME), "{error}");
        assert_eq!(std::fs::read_to_string(dir.path().join(FILE_NAME)).unwrap(), damaged, "not replaced by a file with only current_config");
        assert!(matches!(read(dir.path()), Err(Error::Parse { .. })));
    }
}
