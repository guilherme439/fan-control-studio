# How it works with fan-control

Fan Control Studio is a different window onto fan-control's own configuration. fan-control reads the sensors, computes every curve and drives every fan. Fan Control Studio reads and writes the files fan-control reads, and starts and stops fan-control. It never touches the hardware itself.

## Where fan-control keeps its files

fan-control finds its folders with the `directories` crate. Fan Control Studio asks that crate the same question, so both use the same folders:

| | Configurations and settings | Cache |
|---|---|---|
| Windows | `%APPDATA%\wiiznokes\fan-control\config` | `%LOCALAPPDATA%\wiiznokes\fan-control\cache` |
| Linux | `~/.config/fan-control` | `~/.cache/fan-control` |
| Linux, Flatpak | `~/.var/app/io.github.wiiznokes.fan-control/config/fan-control` | `~/.var/app/io.github.wiiznokes.fan-control/cache/fan-control` |

In the configuration folder:

| File | What it is | Fan Control Studio |
|---|---|---|
| `<name>.toml` | A configuration | Reads and writes it |
| `settings.toml` | fan-control's settings, including `current_config`, the configuration it loads | Reads it; writes only `current_config`, and leaves the rest of the file as it was |
| `hardware.toml` | The hardware fan-control lists with `--write-hardware` | Reads it |

In the cache folder, `cached_config.toml` is fan-control's copy of unsaved changes from its own window, written when that window closes. Fan Control Studio deletes it when it applies a configuration, for the reason below.

Backups go to Fan Control Studio's own data folder, never into fan-control's.

## Finding fan-control

Fan Control Studio works with one fan-control: the one running, started from wherever it was installed. When none is running, it takes the first installed one, in the order below.

| Install | How it is found | How it is run |
|---|---|---|
| Windows installer or winget | The installer's entry under *Apps* (the registry's uninstall keys), or `%LOCALAPPDATA%\fan-control` | `fan-control.exe` |
| Linux package, AUR, or self-built | `fan-control` on the `PATH` | `fan-control` |
| Flatpak | `io.github.wiiznokes.fan-control` installed for the user or the system | `flatpak run io.github.wiiznokes.fan-control` |

## The hardware list

Fan Control Studio needs to know which fan outputs and sensors exist, and what fan-control calls them. It runs `fan-control --write-hardware`, which writes `hardware.toml` and exits. This works while fan-control is running and does not disturb it.

It does this once when the window opens, and again on **Read hardware**. On Windows, the run at launch is skipped when the administrator prompt was declined, so declining never brings a second prompt right away.

## Applying a configuration

fan-control reads its configuration once, when it starts, and has no way to reload it. So **Apply** does this, in this order:

1. **Stop fan-control**, without asking it to quit. When fan-control quits normally, it compares its configuration in memory with the saved file. If they differ, which after an edit here they do, it writes its in-memory version to `cached_config.toml`. That cache takes priority over the saved file at the next start, so your edit would be ignored.
2. **Set `current_config`** in `settings.toml` to the configuration being applied.
3. **Delete `cached_config.toml`**, so the saved file is what loads.
4. **Start fan-control again, the way it was started.** It uses the same program and the same arguments, so `--cli` stays `--cli`. A `-c` argument is pointed at the new configuration. A fan-control run by a systemd service is restarted with `systemctl` instead.

When fan-control stops, the fans it drove are handed back. On Windows, fan-control's hardware helper returns them to the motherboard. On Linux, fan-control has no shutdown handler, so they stay at their last speed for the moment it takes to restart.

## Administrator rights on Windows

fan-control runs as administrator, because it needs those rights to reach the motherboard's fan controller. So stopping it, starting it and asking it for the hardware list need the same rights.

Fan Control Studio's window does not run as administrator. Windows keeps an administrator's window apart from your other programs: keys typed into it never reach them, so Print Screen would not open the Snipping Tool, and files could not be dragged into it from Explorer. Instead:

- **When the window opens, it starts a helper** with administrator rights. This is the one permission prompt. The helper is the same program, started without a window.
- **The helper does three things only:** apply a configuration, start fan-control, and read the hardware list. Everything else, such as editing and saving configurations, happens in the window with your own rights.
- **The two talk over a private channel** (a named pipe). Only your account can open it, only from this computer, and only one program at a time. The window accepts only the helper it started, and the helper serves only the window that started it.
- **The helper never runs a command it is sent.** A request says what to do; the helper finds fan-control's program itself.
- **The helper ends when the window closes.** fan-control keeps running.

If you decline the prompt, the window still opens; the first action that needs the helper asks again. On a standard (non-administrator) account, fan-control runs with your own rights, so there is no helper and no prompt.

On Linux, fan-control runs as the user, and Fan Control Studio needs no extra rights. The exception is a fan-control run as a system service: restarting that asks for a password through `pkexec`.

## Keeping files valid

Fan Control Studio's configuration types mirror fan-control's own, key for key, so what it writes is what fan-control reads.

- **Unknown keys are kept.** If a newer fan-control adds a setting, Fan Control Studio keeps it and writes it back unchanged.
- **Values fan-control would reject are refused.** Two checks catch them: one in the editor, and one again just before writing. Without these checks, fan-control would refuse the whole file and start with no configuration.
- **Values fan-control would quietly change get a warning,** such as a speed above 100 %. They are saved as written.
- **Symlinks are kept.** A configuration that is a symlink, for example into a dotfiles repository, is written through: the file it points to changes, and the link stays.
- **Outside changes are noticed.** If the file changed since it was opened, saving asks before replacing it.

## Compatibility

Fan Control Studio is written against fan-control 26.01's configuration format. fan-control's configuration files carry no version number, so nothing checks that the two match: with another version of fan-control, check the result in fan-control's own window.
