//! Copies of configurations as they were before a save or a deletion, in
//! this editor's own data folder: `<name>.<milliseconds>.toml`, the newest
//! [`BACKUPS_KEPT`] of each configuration.

use std::cmp::Reverse;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::error::{Error, Result};

pub const BACKUPS_KEPT: usize = 20;

/// Keeps `bytes` as the newest backup of configuration `name`.
pub fn keep(backup_dir: &Path, name: &str, bytes: &[u8]) -> Result<()> {
    std::fs::create_dir_all(backup_dir)
        .map_err(|error| Error::io(format!("Could not create {}", backup_dir.display()), error))?;
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|since| since.as_millis()).unwrap_or(0);
    let path = backup_dir.join(format!("{name}.{stamp}.toml"));
    std::fs::write(&path, bytes)
        .map_err(|error| Error::io(format!("Could not write the backup {}", path.display()), error))?;
    prune(backup_dir, name);
    Ok(())
}

fn prune(backup_dir: &Path, name: &str) {
    let Ok(entries) = std::fs::read_dir(backup_dir) else {
        return;
    };
    let prefix = format!("{name}.");
    let mut stamped: Vec<(u128, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            let file = entry.file_name().into_string().ok()?;
            let stamp = file.strip_prefix(&prefix)?.strip_suffix(".toml")?.parse().ok()?;
            Some((stamp, entry.path()))
        })
        .collect();
    stamped.sort_by_key(|(stamp, _)| Reverse(*stamp));
    for (_, old) in stamped.into_iter().skip(BACKUPS_KEPT) {
        let _ = std::fs::remove_file(old);
    }
}
