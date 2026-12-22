//! Running fan-control: finding it, starting it, and asking it for the
//! hardware list.

mod find;
mod launch;
mod wait;

pub use find::{RunningInstance, find_running};
pub use launch::spawn_detached;
pub use wait::run_and_wait;
