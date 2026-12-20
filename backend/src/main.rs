// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // The same program is the administrator helper on Windows, started with
    // its own arguments and without a window.
    if let Some(code) = fan_control_studio_lib::run_helper_if_asked() {
        std::process::exit(code);
    }
    fan_control_studio_lib::run();
}
