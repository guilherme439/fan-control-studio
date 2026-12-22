//! fan-control's `settings.toml`: which configuration it loads, whether it is
//! set to leave every fan alone, and whether it follows changes to its files.
//!
//! This editor reads three keys and writes one, `current_config`, editing the
//! file in place so every other setting stays as fan-control wrote it.

use std::path::Path;

use serde::Serialize;
use toml_edit::{DocumentMut, value};

use crate::error::{Error, Result};
use crate::files::{self, read_text_if_present};

pub const FILE_NAME: &str = "settings.toml";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// The configuration fan-control loads at startup.
    pub current_config: Option<String>,
    /// fan-control's "Disable all controls": it drives no fan at all.
    pub inactive: bool,
    /// fan-control's "Reload config on file change".
    pub reload_config: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            current_config: None,
            inactive: false,
            reload_config: true,
        }
    }
}

/// The settings, or fan-control's defaults when it has not written any.
pub fn read(config_dir: &Path) -> Result<Settings> {
    let path = config_dir.join(FILE_NAME);
    let Some(text) = read_text_if_present(&path)? else {
        return Ok(Settings::default());
    };
    let doc = parse(&text)?;
    Ok(Settings {
        current_config: doc.get("current_config").and_then(|value| value.as_str()).map(str::to_string),
        inactive: doc.get("inactive").and_then(|value| value.as_bool()).unwrap_or(false),
        reload_config: doc.get("reload_config").and_then(|value| value.as_bool()).unwrap_or(true),
    })
}

/// Makes `name` the configuration fan-control loads at its next start.
pub fn set_current_config(config_dir: &Path, name: &str) -> Result<()> {
    let path = config_dir.join(FILE_NAME);
    let text = read_text_if_present(&path)?.unwrap_or_default();
    let mut doc = parse(&text)?;
    doc["current_config"] = value(name);
    files::write(&path, doc.to_string().as_bytes())
}

fn parse(text: &str) -> Result<DocumentMut> {
    text.parse::<DocumentMut>().map_err(|error| Error::Parse {
        file: FILE_NAME.to_string(),
        message: error.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const WRITTEN_BY_FAN_CONTROL: &str = r#"theme = "Dark"
update_delay = 1500
current_config = "my config"
start_at_login = true
inactive = false
start_minimized = true
"#;

    #[test]
    fn reads_the_keys_it_needs() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(FILE_NAME), WRITTEN_BY_FAN_CONTROL).unwrap();
        let settings = read(dir.path()).unwrap();
        assert_eq!(settings.current_config.as_deref(), Some("my config"));
        assert!(!settings.inactive);
        assert!(settings.reload_config, "on unless turned off");

        std::fs::write(dir.path().join(FILE_NAME), "reload_config = false").unwrap();
        assert!(!read(dir.path()).unwrap().reload_config);
    }

    #[test]
    fn a_missing_file_means_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let settings = read(dir.path()).unwrap();
        assert_eq!(settings.current_config, None);
        assert!(!settings.inactive);
    }

    #[test]
    fn changes_only_the_current_configuration() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(FILE_NAME), WRITTEN_BY_FAN_CONTROL).unwrap();
        set_current_config(dir.path(), "quiet").unwrap();
        let text = std::fs::read_to_string(dir.path().join(FILE_NAME)).unwrap();
        assert_eq!(text, WRITTEN_BY_FAN_CONTROL.replace("my config", "quiet"));
    }

    #[test]
    fn creates_the_file_when_fan_control_has_not_yet() {
        let dir = tempfile::tempdir().unwrap();
        set_current_config(dir.path(), "quiet").unwrap();
        assert_eq!(read(dir.path()).unwrap().current_config.as_deref(), Some("quiet"));
    }

    #[test]
    fn keeps_comments_and_settings_it_does_not_know() {
        let dir = tempfile::tempdir().unwrap();
        let top = r#"# tuned by hand
theme = "Light"  # not the default
future_setting = [1, 2]
"#;
        let window = r#"[window]
width = 800
"#;
        std::fs::write(dir.path().join(FILE_NAME), format!("{top}\n{window}")).unwrap();

        set_current_config(dir.path(), "é night").unwrap();

        let text = std::fs::read_to_string(dir.path().join(FILE_NAME)).unwrap();
        assert!(text.starts_with(top), "{text}");
        assert!(text.contains(window), "{text}");
        let doc: toml::Table = toml::from_str(&text).unwrap();
        let current = doc["current_config"].as_str();
        assert_eq!(current, Some("é night"), "a top-level key, not one inside [window]: {text}");
    }

    #[test]
    fn leaves_a_damaged_settings_file_as_it_is() {
        let dir = tempfile::tempdir().unwrap();
        let damaged = "theme = \"Dark\"\ncurrent_config = \"quiet\n";
        std::fs::write(dir.path().join(FILE_NAME), damaged).unwrap();

        let error = set_current_config(dir.path(), "night").unwrap_err();
        assert!(matches!(&error, Error::Parse { file, .. } if file == FILE_NAME), "{error}");
        let text = std::fs::read_to_string(dir.path().join(FILE_NAME)).unwrap();
        assert_eq!(text, damaged, "not replaced by a file with only current_config");
        assert!(matches!(read(dir.path()), Err(Error::Parse { .. })));
    }
}
