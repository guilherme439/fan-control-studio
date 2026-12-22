# Using Fan Control Studio

Fan Control Studio edits the configurations of [fan-control](https://github.com/wiiznokes/fan-control). This guide covers the window, editing curves, and saving the result. For what happens behind the scenes, see [How it works](how-it-works.md).

- [First start](#first-start)
- [The window](#the-window)
- [Editing curves](#editing-curves)
- [Curve types](#curve-types)
- [Temperatures](#temperatures)
- [Fans](#fans)
- [Saving](#saving)
- [Configurations](#configurations)
- [Using the same curves on Windows and Linux](#using-the-same-curves-on-windows-and-linux)
- [Warnings](#warnings)
- [Troubleshooting](#troubleshooting)

## First start

1. Install fan-control and run it once, so it creates its folders.
2. Open Fan Control Studio. It finds fan-control on its own and opens the configuration fan-control is using.
3. It asks fan-control for a list of your fan outputs and temperature sensors. It does this each time it opens, so the list follows hardware and driver changes.

If fan-control is not found, the window says so, with a **Look again** button for after you install it.

## The window

The window has two tabs.

**Fans & Curves** is where most of the work happens:

| Area | What it shows | fan-control's name for it |
|---|---|---|
| **Fans**, on the left | Each fan output: the curve it uses, whether it is on, and which hardware it is | Control |
| **Curves**, on the right | One card per curve: its graph, the temperature it follows, and which fans use it | Graph, Linear, Target, Flat |

**Temperatures & Sensors** lists every sensor fan-control knows and the combined temperatures you made, for renaming and organizing them. See [Temperatures](#temperatures).

The **top bar** shows the configuration you are editing, whether fan-control is running, view options, undo and redo, and **Save**.

**View options** (the four squares in the top bar) sets the size of the curve cards: S, M, L or XL. Cards keep that size whatever the size of the window; a wider window fits more of them. The choice is kept for next time.

A curve and the fans that use it share a color. Each new curve gets a color of its own and keeps it. To choose another, click the colored dot on the curve's card or on one of its fans. Colors are kept by Fan Control Studio for each configuration, not in the configuration file, so fan-control's own window does not show them.

To reorder the curves, drag one by the dotted handle along its top edge, or focus them and use the arrow keys. Like colors, the order is kept by Fan Control Studio on this computer, for each configuration: the configuration file keeps fan-control's own order, which groups curves by type.

## Editing curves

Each curve is a graph of fan speed (up the side) against temperature (along the bottom).

| To | Do this |
|---|---|
| Move a point | Drag it |
| Add a point | Double-click an empty spot, or click **+ Point** |
| Remove a point | Right-click it, or select it and press <kbd>Delete</kbd> |
| Set exact values | Select a point, then type its temperature and speed below the graph |
| Nudge a point | Select it, then use the arrow keys (<kbd>Shift</kbd> moves by 5) |
| Read the speed at a temperature | Hover over the graph |

Points cannot pass each other and cannot leave the 0–100 % range, so the curve is always one fan-control accepts. Beyond the first and last point the speed stays flat; the dashed lines show this.

Pick the temperature a curve follows with its **Temperature** button. The list that opens has:

- **Combined** temperatures, and the sensors other curves already follow (**In use**), at the top.
- Every sensor fan-control knows, by device. Open a device to see its sensors, or type to search them all.
- **Combine sensors**, at the bottom, to make a new combined temperature (the hottest, average or coolest of several) and use it straight away.
- A pencil next to each temperature, for a quick rename or change.

A sensor you pick is added to the configuration for you.

Which fans use a curve is set on the fans, in their **Curve** list. The card shows it in small print at the bottom (**Used by …**); click it to see the fans and jump to one.

## Curve types

Create one with **New curve**. These are fan-control's own types, under clearer names:

| Name here | fan-control's name | What it does |
|---|---|---|
| **Curve** | Graph | Any number of points, joined by straight lines. The one to use by default. |
| **Linear** | Linear | A straight line between a start and an end point. Its menu can turn it into a Curve with the same shape. |
| **Two-speed** | Target | Runs at the idle speed until the temperature reaches the load temperature, then at the load speed until it falls back to the idle temperature. The shaded band between the two is where it keeps whichever speed it had. |
| **Fixed speed** | Flat | Always the same speed, such as a pump at 100 %. |

fan-control applies a curve exactly as drawn, without smoothing. If a temperature jumps around, as some CPU temperatures do, the fan follows those jumps. A flatter curve, or a Two-speed one, keeps it calmer.

## Temperatures

Quick changes fit in a curve's **Temperature** list. The **Temperatures & Sensors** tab has room for the rest:

- **Sensors**, on the left, are every temperature sensor in fan-control's hardware list, by device. **Add** one to the configuration, or rename one to something meaningful; every curve that follows it follows the new name. A badge shows what uses each one.
- **Combined temperatures**, on the right, take the **hottest**, **average** or **coolest** of several sensors. A case-fan curve that follows the hottest of the CPU and the GPU is a common use.

Sensors that a memory module reports but that never change (its limits and resolution) are hidden unless the configuration uses them; a button at the bottom of the list shows them.

## Fans

Each fan has:

- **Curve**: the curve that sets its speed, or **None**. **+ New curve** at the end of the list makes a curve named after the fan and links them.
- **The switch**: whether fan-control drives it. When it is off, fan-control leaves the fan to the motherboard.
- **Output**: which hardware fan output it is. You rarely need to change this.

To reorder the fans, drag one by the dotted handle along its left edge, or by its right edge, or focus the handle and use the arrow keys. The order is saved in the configuration file.

The fan outputs fan-control lists but the configuration leaves out are greyed out under **Not in this configuration**, at the bottom. Add one with its **Add** button, or with **+** above the list. Motherboards often report more fan outputs than they physically have. Leave out the ones with nothing connected.

## Saving

- **Save** writes the configuration file. If fan-control uses this configuration, the fans follow the changes a moment later.
- **Use this configuration** appears when fan-control uses another one. It saves, then makes fan-control switch to this one.

| Shortcut | Action |
|---|---|
| <kbd>Ctrl</kbd>+<kbd>S</kbd> | Save |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> | Use this configuration |
| <kbd>Ctrl</kbd>+<kbd>Z</kbd> | Undo |
| <kbd>Ctrl</kbd>+<kbd>Y</kbd> or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> | Redo |

If fan-control is not running, **Use this configuration** makes it the one fan-control loads next time, and offers to start fan-control.

Before every save, Fan Control Studio keeps a copy of the file it replaces: the last 20 versions of each configuration. Open the folder from the **⋮** menu next to the configuration name.

## Configurations

The **⋮** menu next to the configuration name can:

- **New configuration**: starts with every fan output fan-control lists, each switched off until you give it a curve.
- **Duplicate**: copies the open configuration, including changes you have not saved.
- **Rename**: if fan-control uses this configuration, it keeps using it under the new name.
- **Delete**: a backup is kept.
- **Read hardware from fan-control**: lists your fans and sensors again, as happens each time the window opens.

In the configuration list, **in use** marks the one fan-control uses.

These are the same configurations fan-control's own window shows, and either app can edit them. If a file changes outside Fan Control Studio while you edit it, saving asks whether to replace it or keep the other version.

## Using the same curves on Windows and Linux

fan-control identifies the same fan or sensor differently on each system. On Windows it is a path such as `/lpc/nct6687d/0/control/0`; on Linux it is a name such as `pwm1-nct6687-isa-0a20-pwm1`. So a configuration made on one system lists the other system's hardware as **not on this computer**.

To use a configuration on the other system:

1. Copy its file into fan-control's configuration folder there (see [where fan-control keeps its files](how-it-works.md#where-fan-control-keeps-its-files)).
2. Open it in Fan Control Studio.
3. For each fan marked **not on this computer**, pick the matching hardware in its **Output** list. Sensors are under **Not on this computer** at the top of the **Temperatures & Sensors** tab.

The curves, names and links carry over as they are.

## Warnings

Fan Control Studio warns, next to the item, about anything fan-control would not run as written:

- **Red** (an error): fan-control could not load the file at all, and would start with no configuration. Save is blocked until it is fixed.
- **Orange** (a warning): fan-control loads the file but ignores or changes something. For example, a link to a temperature that no longer exists, or two curve points at the same temperature.

Banners at the top cover fan-control itself:

| Banner | Meaning |
|---|---|
| **Disable all controls is on** | fan-control's own setting that makes it drive no fan. Turn it off in fan-control. |
| **Reload config on file change is off** | fan-control does not notice what you save here until it restarts. Turn the setting on in fan-control. |
| **fan-control kept unsaved changes from its own window** | fan-control saved unsaved edits from its own window when it closed, and loads those instead of your file. If it is not running, **Discard them** puts your file back in charge. If it is running, save them in its window, or select the configuration there again to drop them. |
| **fan-control may not start** | fan-control 26.01 on Windows does not start without its cache folder. **Create the folder** fixes it. |

## Troubleshooting

**Windows asks for administrator permission when Fan Control Studio opens.** That starts a small helper that can start fan-control, which runs as administrator. The window itself runs with your normal rights. If you decline, the first **Start** or **Read hardware** asks again. See [Administrator rights on Windows](how-it-works.md#administrator-rights-on-windows).

**Read hardware does nothing, or fails.** On Windows, fan-control needs the PawnIO driver and the .NET 10 runtime to see motherboard fans. Install them as fan-control's README describes. Without them, only the CPU and GPU show up.

**fan-control did not pick up my changes.** Check that **Reload config on file change** is on in fan-control's settings, and that the configuration is marked **in use** here. If fan-control's own window has unsaved edits, it keeps those: save them there, or select the configuration there again to drop them.

**A fan does not respond.** In the motherboard's BIOS, set that fan header to PWM or DC mode rather than a preset profile, so the BIOS does not take it back.
