<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="96" alt="" />

# Fan Control Studio

**Draw your fan curves instead of typing them.**

A graphical editor for [fan-control](https://github.com/wiiznokes/fan-control) configurations, on Windows and Linux.

</div>

![Fan Control Studio: fans on the left, each using a curve drawn on a graph on the right](docs/images/screenshot.png)

## What it does

- **Every curve is a graph.** Drag points to shape it, double-click to add one, and hover to read the speed at any temperature.
- **See what drives each fan.** Every fan shows the curve it uses, and every curve shows the temperature it follows and the fans that use it.
- **Use the same parts as fan-control.** Curves, linear curves, two-speed curves, fixed speeds, and combined temperatures such as "the hottest of CPU and GPU" are all fan-control's own building blocks, drawn instead of boxed.
- **Apply in one click.** It saves the configuration and restarts fan-control with it.
- **Your files stay safe.** It keeps a backup before every save and has undo and redo. It also warns you about anything fan-control would reject or quietly change.

## Get it

1. Install [fan-control](https://github.com/wiiznokes/fan-control) 26.01 and run it once.
2. Download Fan Control Studio from the [releases](../../releases): the `-setup.exe` for Windows, or the `.AppImage`, `.deb` or `.rpm` for Linux.

> On Linux, fan-control 26.01 stops when its window is closed, and the fans go back to the motherboard's control. Keep its window open; minimizing it is fine.

> On Windows it asks for administrator rights once, when it opens, for a small helper that restarts fan-control and asks it for your hardware list. The window itself runs with your normal rights.

## How it works

Fan Control Studio never reads a sensor or drives a fan; fan-control still does all of that. Fan Control Studio only:

- edits fan-control's configuration files,
- asks fan-control for its hardware list,
- and restarts fan-control so it loads the configuration you chose.

## Learn more

- [Using Fan Control Studio](docs/guide.md)
- [How it works with fan-control](docs/how-it-works.md)
- [Building from source](docs/development.md)

## Supported versions

Each release is made and tested for one version of fan-control. With another version, check the result in fan-control's own window.

| Fan Control Studio | fan-control |
|---|---|
| 0.1.0 | 26.01 |

## License

[GPL-3.0](LICENSE). You may use, change and share Fan Control Studio, and anything you distribute that is built from it must stay open source under the same license.

---

<sub>Fan Control Studio is an independent project. It is not made by or affiliated with fan-control's authors.</sub>
