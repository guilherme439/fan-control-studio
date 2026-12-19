//! fan-control's configuration files: one `<name>.toml` per configuration in
//! its configuration folder, beside `settings.toml` and `hardware.toml`.
//!
//! Every write is atomic (a temporary file renamed over the old one), keeps a
//! copy of what it replaced in this editor's own backup folder, and refuses to
//! overwrite a file that changed since it was read.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

use crate::config::Config;
use crate::error::{Error, Result};

/// Files in the configuration folder that are not configurations.
const NOT_CONFIGS: [&str; 2] = ["settings", "hardware"];
/// Backups kept per configuration.
const BACKUPS_KEPT: usize = 20;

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

/// The configurations fan-control would offer: every `.toml` file in the
/// folder except its settings and hardware files. Files that do not parse
/// are listed with the reason, where fan-control would skip them silently.
pub fn list(config_dir: &Path) -> Result<Vec<ConfigEntry>> {
    let entries = match std::fs::read_dir(config_dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(Error::io(format!("Could not list {}", config_dir.display()), e)),
    };
    let mut configs = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("toml") || !path.is_file() {
            continue;
        }
        let Some(name) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        if NOT_CONFIGS.contains(&name) {
            continue;
        }
        let error = match std::fs::read_to_string(&path) {
            Ok(text) => Config::parse(&text, &format!("{name}.toml")).err().map(|e| e.to_string()),
            Err(e) => Some(e.to_string()),
        };
        configs.push(ConfigEntry {
            name: name.to_string(),
            error,
            modified: modified_ms(&path),
        });
    }
    configs.sort_by_key(|c| c.name.to_lowercase());
    Ok(configs)
}

pub fn read(config_dir: &Path, name: &str) -> Result<LoadedConfig> {
    let path = config_path(config_dir, name)?;
    let bytes = std::fs::read(&path).map_err(|e| Error::io(format!("Could not read {}", path.display()), e))?;
    let text = String::from_utf8_lossy(&bytes);
    Ok(LoadedConfig {
        name: name.to_string(),
        config: Config::parse(&text, &format!("{name}.toml"))?,
        revision: revision(&bytes),
    })
}

/// How [`write`] treats a file that is already there.
pub enum Expect<'a> {
    /// The file must not exist: creating a configuration.
    New,
    /// The file must still be the one read with this revision.
    Revision(&'a str),
    /// Replace whatever is there.
    Any,
}

/// Saves `config` as `name`, returning the new revision.
pub fn write(config_dir: &Path, backup_dir: &Path, name: &str, config: &Config, expect: Expect) -> Result<String> {
    config.check()?;
    let path = config_path(config_dir, name)?;
    let current = match std::fs::read(&path) {
        Ok(bytes) => Some(bytes),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(Error::io(format!("Could not read {}", path.display()), e)),
    };
    match (&expect, &current) {
        (Expect::New, Some(_)) => return Err(Error::AlreadyExists(name.to_string())),
        (Expect::Revision(rev), Some(bytes)) if revision(bytes) != *rev => return Err(Error::Conflict(name.to_string())),
        (Expect::Revision(_), None) => return Err(Error::Conflict(name.to_string())),
        _ => {}
    }

    let text = config.to_toml()?;
    if let Some(bytes) = &current {
        if bytes == text.as_bytes() {
            return Ok(revision(bytes));
        }
        backup(backup_dir, name, bytes)?;
    }
    std::fs::create_dir_all(config_dir).map_err(|e| Error::io(format!("Could not create {}", config_dir.display()), e))?;
    write_atomically(&path, text.as_bytes())?;
    Ok(revision(text.as_bytes()))
}

pub fn delete(config_dir: &Path, backup_dir: &Path, name: &str) -> Result<()> {
    let path = config_path(config_dir, name)?;
    let bytes = std::fs::read(&path).map_err(|e| Error::io(format!("Could not read {}", path.display()), e))?;
    backup(backup_dir, name, &bytes)?;
    std::fs::remove_file(&path).map_err(|e| Error::io(format!("Could not delete {}", path.display()), e))
}

pub fn rename(config_dir: &Path, from: &str, to: &str) -> Result<()> {
    let source = config_path(config_dir, from)?;
    let target = config_path(config_dir, to)?;
    // On Windows a case-only rename finds itself as the target; let it through.
    let same_file = cfg!(windows) && from.to_lowercase() == to.to_lowercase();
    if target.exists() && !same_file {
        return Err(Error::AlreadyExists(to.to_string()));
    }
    std::fs::rename(&source, &target).map_err(|e| Error::io(format!("Could not rename {from} to {to}"), e))
}

/// The path of configuration `name`, if `name` can be one.
///
/// fan-control uses the file name as the configuration's name, so it has to
/// be a plain file name on every platform, and not one of fan-control's own
/// files.
pub fn config_path(config_dir: &Path, name: &str) -> Result<PathBuf> {
    validate_name(name)?;
    Ok(config_dir.join(format!("{name}.toml")))
}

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
    if let Some(c) = name.chars().find(|c| matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control()) {
        return invalid(&format!("it contains {c:?}"));
    }
    if NOT_CONFIGS.iter().any(|n| n.eq_ignore_ascii_case(name)) {
        return invalid("fan-control uses that name for its own file");
    }
    const RESERVED: [&str; 4] = ["con", "prn", "aux", "nul"];
    let lower = name.to_lowercase();
    let stem = lower.split('.').next().unwrap_or(&lower);
    let device = RESERVED.contains(&stem)
        || ((stem.starts_with("com") || stem.starts_with("lpt")) && stem.len() == 4 && stem.as_bytes()[3].is_ascii_digit());
    if device {
        return invalid("Windows reserves that name");
    }
    Ok(())
}

/// Replaces `path` with `bytes` so a reader sees the old file or the new one,
/// never a half-written one.
pub fn write_atomically(path: &Path, bytes: &[u8]) -> Result<()> {
    let file_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("file");
    let temp = path.with_file_name(format!(".{file_name}.{}.tmp", std::process::id()));
    std::fs::write(&temp, bytes).map_err(|e| Error::io(format!("Could not write {}", temp.display()), e))?;
    std::fs::rename(&temp, path).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        Error::io(format!("Could not replace {}", path.display()), e)
    })
}

fn backup(backup_dir: &Path, name: &str, bytes: &[u8]) -> Result<()> {
    std::fs::create_dir_all(backup_dir).map_err(|e| Error::io(format!("Could not create {}", backup_dir.display()), e))?;
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let path = backup_dir.join(format!("{name}.{stamp}.toml"));
    std::fs::write(&path, bytes).map_err(|e| Error::io(format!("Could not write the backup {}", path.display()), e))?;
    prune_backups(backup_dir, name);
    Ok(())
}

fn prune_backups(backup_dir: &Path, name: &str) {
    let Ok(entries) = std::fs::read_dir(backup_dir) else {
        return;
    };
    let prefix = format!("{name}.");
    let mut stamped: Vec<(u128, PathBuf)> = entries
        .flatten()
        .filter_map(|e| {
            let file = e.file_name().into_string().ok()?;
            let stamp = file.strip_prefix(&prefix)?.strip_suffix(".toml")?.parse().ok()?;
            Some((stamp, e.path()))
        })
        .collect();
    stamped.sort_by_key(|(stamp, _)| std::cmp::Reverse(*stamp));
    for (_, old) in stamped.into_iter().skip(BACKUPS_KEPT) {
        let _ = std::fs::remove_file(old);
    }
}

fn revision(bytes: &[u8]) -> String {
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    format!("{:016x}-{}", hasher.finish(), bytes.len())
}

pub fn modified_ms(path: &Path) -> Option<u64> {
    let modified = std::fs::metadata(path).ok()?.modified().ok()?;
    Some(modified.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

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
        for ok in ["my config", "Quiet (night)", "gaming-2", "é ü 漢字", "v1.2", "console", "com10", "lpt", "nullable"] {
            assert!(validate_name(ok).is_ok(), "{ok}");
        }
        // A reserved name stays reserved with an extension after it (NUL.old is NUL).
        for bad in ["", "  ", "a/b", "..\\up", "x:y", "settings", "Hardware", "con", "COM1", "LPT9", "nul.old", "trailing.", " lead", "a\nb"] {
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
}
