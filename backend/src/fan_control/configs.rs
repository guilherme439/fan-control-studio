//! fan-control's configuration files: one `<name>.toml` per configuration in
//! its configuration folder, beside `settings.toml` and `hardware.toml`.
//!
//! Every write is atomic, keeps a backup of what it replaced, and refuses to
//! overwrite a file that changed since it was read.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::backups;
use crate::error::{Error, Result};
use crate::fan_control::config::Config;
use crate::fan_control::settings;
use crate::files::{self, modified_ms, read_if_present, write_atomically};

/// Files in the configuration folder that are not configurations.
const NOT_CONFIGS: [&str; 2] = ["settings", "hardware"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigEntry {
    pub name: String,
    /// Why the file does not open, if it does not.
    pub error: Option<String>,
    /// Milliseconds since the epoch.
    pub modified: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedConfig {
    pub name: String,
    pub config: Config,
    /// Identifies the file's content as read, to detect changes made since.
    pub revision: String,
}

/// How [`write`] treats a file that is already there.
pub enum Expect<'a> {
    /// The file must not exist: creating a configuration.
    New,
    /// The file must be the one read with this revision.
    Revision(&'a str),
    /// Replace whatever is there.
    Any,
}

/// The configurations fan-control offers: every `.toml` file in the folder
/// except its settings and hardware files. A file that does not parse is
/// listed with the reason.
pub fn list(config_dir: &Path) -> Result<Vec<ConfigEntry>> {
    let entries = match std::fs::read_dir(config_dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(Error::io(format!("Could not list {}", config_dir.display()), error)),
    };
    let mut configs = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let is_toml = path.extension().and_then(|extension| extension.to_str()) == Some("toml");
        if !is_toml || !path.is_file() {
            continue;
        }
        let Some(name) = path.file_stem().and_then(|stem| stem.to_str()) else {
            continue;
        };
        if NOT_CONFIGS.contains(&name) {
            continue;
        }
        let error = match std::fs::read_to_string(&path) {
            Ok(text) => Config::parse(&text, &format!("{name}.toml")).err().map(|error| error.to_string()),
            Err(error) => Some(error.to_string()),
        };
        configs.push(ConfigEntry {
            name: name.to_string(),
            error,
            modified: modified_ms(&path),
        });
    }
    configs.sort_by_key(|config| config.name.to_lowercase());
    Ok(configs)
}

pub fn read(config_dir: &Path, name: &str) -> Result<LoadedConfig> {
    let path = config_path(config_dir, name)?;
    let bytes = files::read(&path)?;
    let text = String::from_utf8_lossy(&bytes);
    Ok(LoadedConfig {
        name: name.to_string(),
        config: Config::parse(&text, &format!("{name}.toml"))?,
        revision: revision(&bytes),
    })
}

/// Saves `config` as `name`, returning the new revision.
pub fn write(config_dir: &Path, backup_dir: &Path, name: &str, config: &Config, expect: Expect) -> Result<String> {
    config.check()?;
    let path = config_path(config_dir, name)?;
    let current = read_if_present(&path)?;
    match (&expect, &current) {
        (Expect::New, Some(_)) => return Err(Error::AlreadyExists(name.to_string())),
        (Expect::Revision(read_as), Some(bytes)) if revision(bytes) != *read_as => {
            return Err(Error::Conflict(name.to_string()));
        }
        (Expect::Revision(_), None) => return Err(Error::Conflict(name.to_string())),
        _ => {}
    }

    let text = config.to_toml()?;
    if let Some(bytes) = &current {
        if bytes == text.as_bytes() {
            return Ok(revision(bytes));
        }
        backups::keep(backup_dir, name, bytes)?;
    }
    std::fs::create_dir_all(config_dir)
        .map_err(|error| Error::io(format!("Could not create {}", config_dir.display()), error))?;
    write_atomically(&path, text.as_bytes())?;
    Ok(revision(text.as_bytes()))
}

/// Deletes a configuration, keeping a backup of it.
pub fn delete(config_dir: &Path, backup_dir: &Path, name: &str) -> Result<()> {
    let path = config_path(config_dir, name)?;
    let bytes = files::read(&path)?;
    backups::keep(backup_dir, name, &bytes)?;
    std::fs::remove_file(&path).map_err(|error| Error::io(format!("Could not delete {}", path.display()), error))
}

/// Renames a configuration, and fan-control's choice of it with it.
pub fn rename(config_dir: &Path, from: &str, to: &str) -> Result<()> {
    let source = config_path(config_dir, from)?;
    let target = config_path(config_dir, to)?;
    // On Windows a case-only rename finds itself as the target.
    let same_file = cfg!(windows) && from.to_lowercase() == to.to_lowercase();
    if target.exists() && !same_file {
        return Err(Error::AlreadyExists(to.to_string()));
    }
    std::fs::rename(&source, &target)
        .map_err(|error| Error::io(format!("Could not rename {from} to {to}"), error))?;
    if settings::read(config_dir)?.current_config.as_deref() == Some(from) {
        settings::set_current_config(config_dir, to)?;
    }
    Ok(())
}

/// The path of configuration `name`, if `name` can be one: fan-control uses
/// the file name as the configuration's name.
fn config_path(config_dir: &Path, name: &str) -> Result<PathBuf> {
    validate_name(name)?;
    Ok(config_dir.join(format!("{name}.toml")))
}

/// Refuses a name that is not a plain file name on every platform, or that
/// is one of fan-control's own files.
pub fn validate_name(name: &str) -> Result<()> {
    let invalid = |why: &str| Err(Error::msg(format!("\"{name}\" cannot be a configuration name: {why}")));
    if name.trim().is_empty() {
        return invalid("it is empty");
    }
    if name != name.trim() || name.ends_with('.') {
        return invalid("it starts or ends with a space, or ends with a dot");
    }
    if name.chars().count() > 100 {
        return invalid("it is longer than 100 characters");
    }
    if let Some(character) = name.chars().find(|&character| is_forbidden_in_file_names(character)) {
        return invalid(&format!("it contains {character:?}"));
    }
    if NOT_CONFIGS.iter().any(|own| own.eq_ignore_ascii_case(name)) {
        return invalid("fan-control uses that name for its own file");
    }
    if is_windows_device_name(name) {
        return invalid("Windows reserves that name");
    }
    Ok(())
}

fn is_forbidden_in_file_names(character: char) -> bool {
    matches!(character, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || character.is_control()
}

/// CON, PRN, AUX, NUL, COM1 to COM9 and LPT1 to LPT9, with any extension.
fn is_windows_device_name(name: &str) -> bool {
    const RESERVED: [&str; 4] = ["con", "prn", "aux", "nul"];
    let lower = name.to_lowercase();
    let stem = lower.split('.').next().unwrap_or(&lower);
    let is_numbered_port = (stem.starts_with("com") || stem.starts_with("lpt"))
        && stem.len() == 4
        && stem.as_bytes()[3].is_ascii_digit();
    RESERVED.contains(&stem) || is_numbered_port
}

fn revision(bytes: &[u8]) -> String {
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    format!("{:016x}-{}", hasher.finish(), bytes.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backups::BACKUPS_KEPT;

    const SIMPLE: &str = "[[Flat]]\nname = \"full\"\nvalue = 100\n";

    fn dirs() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let root = tempfile::tempdir().unwrap();
        let config = root.path().join("config");
        let backups = root.path().join("backups");
        std::fs::create_dir_all(&config).unwrap();
        (root, config, backups)
    }

    #[test]
    fn lists_configurations_but_not_fan_controls_own_files() {
        let (_root, config, _) = dirs();
        std::fs::write(config.join("settings.toml"), "theme = \"Dark\"\n").unwrap();
        std::fs::write(config.join("hardware.toml"), "").unwrap();
        std::fs::write(config.join("quiet.toml"), SIMPLE).unwrap();
        std::fs::write(config.join("broken.toml"), "[[Flat]]\nname = 1\n").unwrap();
        std::fs::write(config.join("notes.txt"), "").unwrap();
        let listed = list(&config).unwrap();
        let names: Vec<_> = listed.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["broken", "quiet"]);
        assert!(listed[0].error.is_some());
        assert!(listed[1].error.is_none());
    }

    #[test]
    fn a_missing_folder_has_no_configurations() {
        let (_root, config, _) = dirs();
        assert!(list(&config.join("nope")).unwrap().is_empty());
    }

    #[test]
    fn saves_and_reads_back() {
        let (_root, config, backups) = dirs();
        let loaded_config = Config::parse(SIMPLE, "x").unwrap();
        let rev = write(&config, &backups, "quiet", &loaded_config, Expect::New).unwrap();
        let loaded = read(&config, "quiet").unwrap();
        assert_eq!(loaded.revision, rev);
        assert_eq!(loaded.config, loaded_config);
    }

    #[test]
    fn creating_refuses_an_existing_name() {
        let (_root, config, backups) = dirs();
        std::fs::write(config.join("quiet.toml"), SIMPLE).unwrap();
        let c = Config::parse(SIMPLE, "x").unwrap();
        assert!(matches!(write(&config, &backups, "quiet", &c, Expect::New), Err(Error::AlreadyExists(_))));
    }

    #[test]
    fn refuses_to_overwrite_a_file_changed_since_it_was_read() {
        let (_root, config, backups) = dirs();
        std::fs::write(config.join("quiet.toml"), SIMPLE).unwrap();
        let loaded = read(&config, "quiet").unwrap();
        std::fs::write(config.join("quiet.toml"), SIMPLE.replace("100", "90")).unwrap();
        let result = write(&config, &backups, "quiet", &loaded.config, Expect::Revision(&loaded.revision));
        assert!(matches!(result, Err(Error::Conflict(_))));
        // Replacing it anyway is the user's call.
        write(&config, &backups, "quiet", &loaded.config, Expect::Any).unwrap();
        assert_eq!(read(&config, "quiet").unwrap().config, loaded.config);
    }

    #[test]
    fn saving_unchanged_content_writes_nothing() {
        let (_root, config, backups) = dirs();
        let c = Config::parse(SIMPLE, "x").unwrap();
        let first = write(&config, &backups, "quiet", &c, Expect::New).unwrap();
        let second = write(&config, &backups, "quiet", &c, Expect::Revision(&first)).unwrap();
        assert_eq!(first, second);
        assert!(!backups.exists(), "no backup of an unchanged file");
    }

    #[test]
    fn refuses_a_value_fan_control_cannot_load() {
        let (_root, config, backups) = dirs();
        let mut c = Config::parse(SIMPLE, "x").unwrap();
        c.flats[0].value = 70000;
        assert!(write(&config, &backups, "quiet", &c, Expect::New).is_err());
        assert!(!config.join("quiet.toml").exists());
    }

    #[test]
    fn deletes_with_a_backup() {
        let (_root, config, backups) = dirs();
        std::fs::write(config.join("quiet.toml"), SIMPLE).unwrap();
        delete(&config, &backups, "quiet").unwrap();
        assert!(!config.join("quiet.toml").exists());
        assert_eq!(std::fs::read_dir(&backups).unwrap().count(), 1);
    }

    #[test]
    fn renames() {
        let (_root, config, _) = dirs();
        std::fs::write(config.join("quiet.toml"), SIMPLE).unwrap();
        std::fs::write(config.join("loud.toml"), SIMPLE).unwrap();
        assert!(matches!(rename(&config, "quiet", "loud"), Err(Error::AlreadyExists(_))));
        rename(&config, "quiet", "silent").unwrap();
        assert!(config.join("silent.toml").exists());
        assert!(!config.join("quiet.toml").exists());
    }

    #[test]
    fn accepts_ordinary_names_and_refuses_unsafe_ones() {
        // Near misses of Windows' reserved device names are ordinary names.
        let ordinary = [
            "my config", "Quiet (night)", "gaming-2", "é ü 漢字", "v1.2",
            "console", "com10", "lpt", "nullable",
        ];
        for ok in ordinary {
            assert!(validate_name(ok).is_ok(), "{ok}");
        }
        // A reserved name stays reserved with an extension after it (NUL.old is NUL).
        let unsafe_names = [
            "", "  ", "a/b", "..\\up", "x:y", "a\nb", " lead", "trailing.",
            "settings", "Hardware", "con", "COM1", "LPT9", "nul.old",
        ];
        for bad in unsafe_names {
            assert!(validate_name(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn does_not_recreate_a_configuration_deleted_since_it_was_read() {
        let (_root, config, backups) = dirs();
        std::fs::write(config.join("quiet.toml"), SIMPLE).unwrap();
        let loaded = read(&config, "quiet").unwrap();
        std::fs::remove_file(config.join("quiet.toml")).unwrap();

        let result = write(&config, &backups, "quiet", &loaded.config, Expect::Revision(&loaded.revision));
        assert!(matches!(result, Err(Error::Conflict(_))));
        assert!(!config.join("quiet.toml").exists());
    }

    #[test]
    fn creates_the_folder_when_fan_control_has_not_yet_and_leaves_no_temporary_files() {
        let root = tempfile::tempdir().unwrap();
        let config = root.path().join("never-run").join("config");
        let c = Config::parse(SIMPLE, "x").unwrap();

        write(&config, &root.path().join("backups"), "quiet", &c, Expect::New).unwrap();

        let files: Vec<_> = std::fs::read_dir(&config).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(files, ["quiet.toml"]);
    }

    #[test]
    fn prunes_only_that_configurations_oldest_backups() {
        let (_root, config, backups) = dirs();
        // Another configuration whose name starts the same way.
        let mut other = Config::parse(SIMPLE, "x").unwrap();
        write(&config, &backups, "quiet.v2", &other, Expect::New).unwrap();
        for value in 1..=3 {
            other.flats[0].value = value;
            write(&config, &backups, "quiet.v2", &other, Expect::Any).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(2));
        }

        let mut c = Config::parse(SIMPLE, "x").unwrap();
        write(&config, &backups, "quiet", &c, Expect::New).unwrap();
        let saves = BACKUPS_KEPT as i64 + 5;
        for value in 0..saves {
            c.flats[0].value = value;
            write(&config, &backups, "quiet", &c, Expect::Any).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(2));
        }

        let mut ours: Vec<(u128, String)> = Vec::new();
        let mut theirs = 0;
        for entry in std::fs::read_dir(&backups).unwrap() {
            let file = entry.unwrap().file_name().into_string().unwrap();
            if file.starts_with("quiet.v2.") {
                theirs += 1;
            } else {
                let stamp = file.strip_prefix("quiet.").unwrap().strip_suffix(".toml").unwrap().parse().unwrap();
                ours.push((stamp, std::fs::read_to_string(backups.join(&file)).unwrap()));
            }
        }
        assert_eq!(theirs, 3, "another configuration's backups are not this one's to prune");
        assert_eq!(ours.len(), BACKUPS_KEPT);
        ours.sort();
        let newest = Config::parse(&ours.last().unwrap().1, "x").unwrap();
        assert_eq!(newest.flats[0].value, saves - 2, "the newest backup is the version before the last save");
        let oldest = Config::parse(&ours[0].1, "x").unwrap();
        assert_eq!(oldest.flats[0].value, saves - 1 - BACKUPS_KEPT as i64, "the oldest ones went first");
    }

    #[test]
    fn renames_to_a_different_case_of_the_same_name() {
        let (_root, config, _) = dirs();
        std::fs::write(config.join("quiet.toml"), SIMPLE).unwrap();

        rename(&config, "quiet", "Quiet").unwrap();

        let names: Vec<_> = list(&config).unwrap().into_iter().map(|c| c.name).collect();
        assert_eq!(names, ["Quiet"]);
        assert_eq!(read(&config, "Quiet").unwrap().config, Config::parse(SIMPLE, "x").unwrap());
    }

    fn settings_naming(dir: &Path, current: &str) {
        let settings = format!("theme = \"Dark\"\ncurrent_config = \"{current}\"\n");
        std::fs::write(dir.join("settings.toml"), settings).unwrap();
    }

    #[test]
    fn renaming_the_configuration_in_use_keeps_fan_control_on_it() {
        let (_root, config, _) = dirs();
        std::fs::write(config.join("quiet.toml"), SIMPLE).unwrap();
        settings_naming(&config, "quiet");

        rename(&config, "quiet", "night").unwrap();

        assert!(config.join("night.toml").is_file());
        assert_eq!(settings::read(&config).unwrap().current_config.as_deref(), Some("night"));
    }

    #[test]
    fn renaming_another_configuration_leaves_fan_controls_choice_alone() {
        let (_root, config, _) = dirs();
        std::fs::write(config.join("quiet.toml"), SIMPLE).unwrap();
        std::fs::write(config.join("loud.toml"), SIMPLE).unwrap();
        settings_naming(&config, "quiet");
        let before = std::fs::read_to_string(config.join("settings.toml")).unwrap();

        rename(&config, "loud", "gaming").unwrap();
        assert_eq!(std::fs::read_to_string(config.join("settings.toml")).unwrap(), before);

        // A rename that fails leaves the settings pointing where they did.
        assert!(rename(&config, "quiet", "gaming").is_err());
        assert_eq!(settings::read(&config).unwrap().current_config.as_deref(), Some("quiet"));
        assert!(config.join("quiet.toml").is_file());
    }
}
