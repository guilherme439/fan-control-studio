//! Running fan-control: finding it, stopping it, starting it again.
//!
//! fan-control reads its configuration only when it starts and offers no way
//! to ask a running instance to reload, so making it use a new configuration
//! means stopping it and starting it again. It is started again the way it
//! was started (same program, same arguments), so a user who runs it with
//! `--cli`, or as a service, keeps running it that way.

mod find;
mod launch;
mod service;
mod stop;
mod wait;

pub use find::{RunningInstance, find_running};
pub use launch::{launch_command, spawn_detached};
pub use service::{ServiceUnit, restart_service};
pub use stop::stop;
pub use wait::run_and_wait;
