//! Choosing the configuration fan-control uses.

use std::io::ErrorKind;

use crate::error::{Error, Result};
use crate::fan_control::install::Installation;
use crate::fan_control::{configs, settings};

/// Makes `name` the configuration fan-control uses. A running fan-control
/// notices the change in its settings; another loads it at its next start.
pub fn use_config(install: &Installation, name: &str) -> Result<()> {
    configs::validate_name(name)?;
    clear_cached_config(install)?;
    settings::set_current_config(&install.config_dir, name)
}

/// Deletes fan-control's cached configuration, so the saved file is what it
/// loads at its next start.
pub fn clear_cached_config(install: &Installation) -> Result<()> {
    let path = install.cached_config();
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        Err(error) => {
            let context = format!("Could not delete fan-control's cached configuration {}", path.display());
            Err(Error::io(context, error))
        }
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;
    use crate::fan_control::install::{InstallKind, Launch};

    /// A fan-control that uses "old", with unsaved changes in its cache.
    fn install(root: &Path) -> Installation {
        let install = Installation {
            kind: InstallKind::Native,
            launch: Launch::program("/usr/bin/fan-control"),
            config_dir: root.join("config"),
            cache_dir: root.join("cache"),
        };
        std::fs::create_dir_all(&install.config_dir).unwrap();
        std::fs::create_dir_all(&install.cache_dir).unwrap();
        settings::set_current_config(&install.config_dir, "old").unwrap();
        std::fs::write(install.cached_config(), "unsaved").unwrap();
        install
    }

    fn current_config(install: &Installation) -> Option<String> {
        settings::read(&install.config_dir).unwrap().current_config
    }

    #[test]
    fn selects_the_configuration_and_drops_the_cached_one() {
        let root = tempfile::tempdir().unwrap();
        let install = install(root.path());

        use_config(&install, "quiet").unwrap();

        assert_eq!(current_config(&install).as_deref(), Some("quiet"));
        assert!(!install.cached_config().exists(), "it would win at the next start");
        use_config(&install, "night").expect("a missing cache is fine");
    }

    #[test]
    fn refuses_a_name_fan_control_could_not_use_before_touching_anything() {
        let root = tempfile::tempdir().unwrap();
        let install = install(root.path());

        assert!(use_config(&install, "../elsewhere").is_err());

        assert_eq!(current_config(&install).as_deref(), Some("old"));
        assert!(install.cached_config().exists());
    }
}
