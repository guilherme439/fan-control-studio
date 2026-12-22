<div align="center">

<img src="backend/icons/128x128@2x.png" width="96" alt="" />

# Fan Control Studio

**A graphical editor for [fan-control](https://github.com/wiiznokes/fan-control) configurations, on Windows and Linux.**

</div>

![Fan Control Studio: fans on the left, each using a curve drawn on a graph on the right](docs/images/screenshot.png)

## Install

1. Install [fan-control](https://github.com/wiiznokes/fan-control), in a [supported version](#supported-versions), and run it once.
2. Download Fan Control Studio from the [releases](../../releases):
   - Windows: the `-setup.exe`
   - Linux: the `.AppImage`, `.deb` or `.rpm`


> On Linux, fan-control 26.01 stops when its window is closed, and the fans go back to the motherboard's control. Keep its window open; minimizing it is fine.

> On Windows, Fan Control Studio asks for administrator rights once, when it opens, for a small helper that starts fan-control and asks it for your hardware list. Its window runs with your normal rights.

## Supported versions

Fan Control Studio is a window onto fan-control, which does the real work underneath: it reads the sensors and drives the fans. Fan Control Studio never touches the hardware itself. It edits fan-control's configuration files, asks fan-control for its hardware list, and tells fan-control which configuration to use. A running fan-control picks up the changes by itself.

So each release is made for the configuration files of one fan-control version. With another version, check the result in fan-control's own window.

| Fan Control Studio | fan-control |
|---|---|
| 0.2 | a version after 26.01 that has the setting **Reload config on file change** |
| 0.1 | 26.01 |

## Learn more

- [Using Fan Control Studio](docs/guide.md)
- [How it works with fan-control](docs/how-it-works.md)
- [Building from source](docs/development.md)

## License

[GPL-3.0](LICENSE). You may use, change and share Fan Control Studio, and anything you distribute that is built from it must stay open source under the same license.

---

<sub>Fan Control Studio is an independent project. It is not made by or affiliated with fan-control's authors.</sub>
