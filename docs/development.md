# Building from source

Fan Control Studio is a [Tauri 2](https://v2.tauri.app) app:

- **The interface** is in [Svelte 5](https://svelte.dev) and TypeScript, built with Vite.
- **The backend** is in Rust. It reads and writes fan-control's files and runs fan-control.

## Prerequisites

- [Node.js](https://nodejs.org) LTS, 22.12 or newer
- [Rust](https://rustup.rs) 1.95 or newer
- **Windows:** Visual Studio Build Tools, with *Desktop development with C++*. WebView2 comes with Windows 10 and 11.
- **Linux (Debian, Ubuntu):**
  ```sh
  sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
  ```

## Commands

The same commands work on Windows and Linux. Run `npm install` once first.

| Command | What it does |
|---|---|
| `npm start` | Runs the app, reloading the interface on changes |
| `npm test` | Interface tests (Vitest) |
| `npm run test:backend` | Backend tests (`cargo test`) |
| `npm run check` | Type checks (svelte-check, tsc) |
| `npm run test:all` | Type checks, then both test suites: what CI runs, minus the build |
| `npm run bundle` | Installers, in `src-tauri/target/release/bundle` |

Both builds run the window with the user's rights. On Windows, for an administrator's account, the window starts a helper with administrator rights at launch: the same program, started with `--privileged-helper`, through one permission prompt. See `src-tauri/src/helper.rs`. `cargo test` runs the helper end to end without the prompt (`src-tauri/tests/helper.rs`).

## Layout

```
src/                     the interface
  App.svelte             the window
  components/            the two tabs' panels, the curve chart, pickers, dialogs
  lib/
    types.ts             fan-control's configuration, as its files spell it
    model.ts             operations that keep links between items whole
    evaluate.ts          how fan-control computes each curve, for drawing
    validate.ts          what fan-control would reject or change
    hardware.ts          presenting fan-control's hardware list
    temperatures.ts      temperatures and sensors, as the pickers list them
    studio.svelte.ts     the editor's state: open configuration, undo, saving
    api.ts               calls to the backend
src-tauri/               the backend
  src/
    config.rs            the configuration file, read and written
    store.rs             configuration files: list, atomic writes, backups
    settings.rs          settings.toml
    hardware.rs          hardware.toml and --write-hardware
    install.rs           finding fan-control and its folders
    process.rs           finding, stopping and starting fan-control
    apply.rs             applying a configuration
    privileged.rs        the work that needs fan-control's rights, as requests
    helper.rs            the administrator helper on Windows, and its pipe
    elevation.rs         administrator rights on Windows
    lib.rs               the commands the interface calls
  tests/helper.rs        the helper, end to end
docs/                    this documentation
```

## Principles

- **fan-control decides; this draws.** Add no behavior fan-control does not have. When fan-control gains a feature, the types in `types.ts` and `config.rs` follow it.
- **Match fan-control's own rules.** `evaluate.ts` follows fan-control's code, and its tests use fan-control's own expectations. `validate.ts` mirrors what fan-control does when it loads a file.
- **Never lose a user's file.** Keep unknown keys, write atomically, back up, and detect changes made by other programs.

## Testing against fan-control

Unit tests cover the file format, the rules above, and the process handling that can be tested without fan-control. Before a release, also check by hand on each platform:

1. A configuration saved here loads in fan-control's own window.
2. **Apply** restarts fan-control with the new configuration, and the fans follow it.
3. **Read hardware** lists the fan outputs and sensors fan-control's own window shows.

## Supporting a new fan-control version

1. Read what changed in fan-control's configuration format and loading rules, and follow it in `types.ts`, `config.rs`, `evaluate.ts` and `validate.ts`.
2. Set `TESTED_VERSION` in `src-tauri/src/install.rs`; the warning banner compares against it.
3. Add a row to the **Supported versions** table in the README.
