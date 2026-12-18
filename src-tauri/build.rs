fn main() {
    let mut attributes = tauri_build::Attributes::new();

    // A release build asks for administrator rights once, at launch, as
    // fan-control itself does: fan-control runs as administrator, so starting
    // it, stopping it and asking it for the hardware list need them, and with
    // them nothing prompts again. A development build keeps the default
    // manifest, so `tauri dev` can start it, and prompts per action instead.
    let release = std::env::var("PROFILE").as_deref() == Ok("release");
    if release && std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        attributes = attributes.windows_attributes(
            tauri_build::WindowsAttributes::new().app_manifest(include_str!("windows-app-manifest.xml")),
        );
    }
    println!("cargo:rerun-if-changed=windows-app-manifest.xml");

    tauri_build::try_build(attributes).expect("failed to run the Tauri build script");
}
