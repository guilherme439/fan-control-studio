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
| `npm run bundle` | Installers, in `backend/target/release/bundle` |

Both builds run the window with the user's rights. On Windows, for an administrator's account, the window starts a helper with administrator rights at launch: the same program, started with `--privileged-helper`, through one permission prompt. See `backend/src/rights/helper.rs`. `cargo test` runs the helper end to end without the prompt (`backend/tests/helper.rs`).

## Layout

Everything that knows fan-control lives in two folders: `frontend/fan-control/` and `backend/src/fan_control/`. The rest of the interface works on the studio's own model of a configuration (`frontend/studio/config.ts`): fans, curves and temperatures, in its own words. `frontend/fan-control/convert.ts` translates between that model and fan-control's file.

```
frontend/                   the interface
  App.svelte                the window
  fan-control/              fan-control, as the interface sees it
    schema.ts               fan-control's configuration file, as it spells it
    convert.ts              that file to the studio's model, and back
    client.ts               fan-control's files and fan-control itself, in the studio's terms
    backend.ts              the backend's commands
    speeds.ts               how fan-control computes each curve's speed
    issues.ts               what fan-control would reject or change
    links.ts                which item a name reaches, and what may follow what
    hardware.ts             fan-control's hardware list: devices and names
    configNames.ts          what a configuration may be called
  studio/                   the editor
    config.ts               the studio's model of a configuration
    names.ts                names, and the links they make
    fans.ts, curves.ts, temperatures.ts, hardware.ts
                            operations on each kind of item
    studio.svelte.ts        the editor's state: open configuration, saving, applying
    history.svelte.ts       undo and redo
    dialogs.svelte.ts, toasts.svelte.ts
                            questions and messages
  preferences/              curve colors, curve order and card size, kept on this computer
  ui/                       the components
    fans/, curves/, temperatures/
                            each tab's panels and cards
    shell/                  the top bar, banners, welcome screen, toasts and dialogs
    controls/               small shared controls
backend/                    the backend, in Rust
  src/
    lib.rs                  the app's state and the commands it offers
    commands/               the commands the interface calls
    fan_control/            fan-control's files, finding it, running it, applying a configuration
      process/              finding, stopping and starting fan-control
    rights/                 the work that needs fan-control's rights, and the administrator helper on Windows
    backups.rs              copies of every configuration replaced
    files.rs                reading and writing files
  tests/helper.rs           the helper, end to end
docs/                       this documentation
release-notes/              the text of each release, by version
```

## Principles

- **fan-control decides; this draws.** Add no behavior fan-control does not have. When fan-control gains a feature, `frontend/fan-control/schema.ts` and `backend/src/fan_control/config.rs` follow it.
- **Match fan-control's own rules.** `speeds.ts` follows fan-control's code, and its tests use fan-control's own expectations. `issues.ts` mirrors what fan-control does when it loads a file.
- **Never lose a user's file.** Keep unknown keys, write through symlinks, back up, and detect changes made by other programs.

## Testing against fan-control

Unit tests cover the file format, the rules above, and the process handling that can be tested without fan-control. Before a release, also check by hand on each platform:

1. A configuration saved here loads in fan-control's own window.
2. **Apply** restarts fan-control with the new configuration, and the fans follow it.
3. **Read hardware** lists the fan outputs and sensors fan-control's own window shows.

## Releasing

1. Set the new version in `package.json`, `backend/tauri.conf.json` and `backend/Cargo.toml`, and let `npm install` and `cargo build` update the lockfiles.
2. Write the release's text in `release-notes/<version>.md`.
3. Commit, then tag the commit `v<version>` and push the tag. The release workflow builds the installers and attaches them to a draft release with that text.
4. Check the draft and publish it.

## Supporting a new fan-control version

1. Read what changed in fan-control's configuration format and loading rules, and follow it in `frontend/fan-control/` and `backend/src/fan_control/config.rs`.
2. Add a row to the **Supported versions** table in the README.
