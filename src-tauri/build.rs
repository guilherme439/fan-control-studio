fn main() {
    // The window runs with the user's rights, and says so in its manifest.
    // On Windows, the work that needs administrator rights runs in a helper
    // it starts: see src/rights/helper.rs.
    let attributes = tauri_build::Attributes::new()
        .windows_attributes(tauri_build::WindowsAttributes::new().app_manifest(include_str!("windows-app-manifest.xml")));
    println!("cargo:rerun-if-changed=windows-app-manifest.xml");
    tauri_build::try_build(attributes).expect("failed to run the Tauri build script");
}
