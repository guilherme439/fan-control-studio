# Using Fan Control Studio

Fan Control Studio edits the configurations of [fan-control](https://github.com/wiiznokes/fan-control). This guide covers the window, editing curves, and applying the result. For what happens behind the scenes, see [How it works](how-it-works.md).

- [First start](#first-start)
- [The window](#the-window)
- [Editing curves](#editing-curves)
- [Curve types](#curve-types)
- [Temperatures](#temperatures)
- [Fans](#fans)
- [Saving and applying](#saving-and-applying)
- [Configurations](#configurations)
- [Using the same curves on Windows and Linux](#using-the-same-curves-on-windows-and-linux)
- [Warnings](#warnings)
- [Troubleshooting](#troubleshooting)

## First start

1. Install fan-control and run it once, so it creates its folders.
2. Open Fan Control Studio. It finds fan-control on its own and opens the configuration fan-control is using.
3. The first time, it has no list of your hardware. Click **Read hardware**, and fan-control lists your fan outputs and temperature sensors. Do it again after changing hardware.

If fan-control is not found, the window says so, with a **Look again** button for after you install it.

## The window

| Area | What it shows | fan-control's name for it |
|---|---|---|
| **Fans**, on the left | Each fan output: the curve it follows, whether it is on, and which hardware it is | Control |
| **Temperatures**, below the fans | The sensors your curves follow, and combinations of them | Temp, CustomTemp |
| **Curves**, on the right | One card per curve: its graph, the temperature it follows, and the fans that follow it | Graph, Linear, Target, Flat |
| **Top bar** | The configuration you are editing, whether fan-control is running, undo and redo, **Save**, and **Apply** | |

A curve and the fans that follow it share a color.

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

Pick the temperature a curve follows in its **Follows** list. It offers the temperatures already in the configuration, and every sensor fan-control knows. A sensor you pick is added to the configuration for you.

To make fans follow a curve, use the **+** next to **Fans** on its card, or the fan's own **Follows** list.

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

- **Sensors** come from fan-control's hardware list. Rename them to something meaningful; every curve that follows one follows the new name.
- **Combined temperatures** take the **hottest**, **average** or **coolest** of several sensors. A case-fan curve that follows the hottest of the CPU and the GPU is a common use.

## Fans

Each fan has:

- **Follows**: the curve that sets its speed, or **Nothing**.
- **The switch**: whether fan-control drives it. When it is off, fan-control leaves the fan to the motherboard.
- **Output**: which hardware fan output it is. You rarely need to change this.

Use **+** above the list to add a fan output that is not in the configuration yet. Motherboards often report more fan outputs than they physically have. Leave out the ones with nothing connected.

## Saving and applying

fan-control reads its configuration only when it starts. So there are two steps:

- **Save** writes the configuration file. fan-control keeps running the old version until it restarts.
- **Apply** saves, then restarts fan-control with this configuration. For a configuration fan-control is not using yet, the button says **Use this configuration**.

| Shortcut | Action |
|---|---|
| <kbd>Ctrl</kbd>+<kbd>S</kbd> | Save |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> | Apply |
| <kbd>Ctrl</kbd>+<kbd>Z</kbd> | Undo |
| <kbd>Ctrl</kbd>+<kbd>Y</kbd> or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> | Redo |

If fan-control is not running, Apply makes the configuration the one fan-control loads next time, and offers to start fan-control.

Before every save, Fan Control Studio keeps a copy of the file it replaces: the last 20 versions of each configuration. Open the folder from the **⋮** menu next to the configuration name.

## Configurations

The **⋮** menu next to the configuration name can:

- **New configuration**: starts with every fan output fan-control lists, each switched off until you give it a curve.
- **Duplicate**: copies the open configuration, including changes you have not saved.
- **Rename**: if fan-control uses this configuration, it keeps using it under the new name.
- **Delete**: a backup is kept.
- **Read hardware from fan-control**: lists your fans and sensors again.

In the configuration list, **in use** marks the one fan-control loads.

These are the same configurations fan-control's own window shows, and either app can edit them. If a file changes outside Fan Control Studio while you edit it, saving asks whether to replace it or keep the other version.

## Using the same curves on Windows and Linux

fan-control identifies the same fan or sensor differently on each system. On Windows it is a path such as `/lpc/nct6687d/0/control/0`; on Linux it is a name such as `pwm1-nct6687-isa-0a20-pwm1`. So a configuration made on one system lists the other system's hardware as **not on this computer**.

To use a configuration on the other system:

1. Copy its file into fan-control's configuration folder there (see [where fan-control keeps its files](how-it-works.md#where-fan-control-keeps-its-files)).
2. Open it in Fan Control Studio.
3. For each fan and sensor marked **not on this computer**, pick the matching hardware in its **Output** or sensor list.

The curves, names and links carry over as they are.

## Warnings

Fan Control Studio warns, next to the item, about anything fan-control would not run as written:

- **Red** (an error): fan-control could not load the file at all, and would start with no configuration. Save is blocked until it is fixed.
- **Orange** (a warning): fan-control loads the file but ignores or changes something. For example, a link to a temperature that no longer exists, or two curve points at the same temperature.

Banners at the top cover fan-control itself:

| Banner | Meaning |
|---|---|
| **Disable all controls is on** | fan-control's own setting that makes it drive no fan. Turn it off in fan-control. |
| **fan-control kept unsaved changes from its own window** | fan-control saved unsaved edits from its own window when it closed, and will load those instead of your file. Apply, or **Discard them**, puts your file back in charge. |
| **fan-control may not start** | fan-control 26.01 on Windows does not start without its cache folder. **Create the folder** fixes it. |
| **This editor was made for fan-control 26.01** | Your fan-control is a different version. Check the result in fan-control's own window. |

## Troubleshooting

**Every action asks for administrator permission.** That happens with a build made for development. The released version asks once, when it opens.

**Read hardware does nothing, or fails.** On Windows, fan-control needs the PawnIO driver and the .NET 10 runtime to see motherboard fans. Install them as fan-control's README describes. Without them, only the CPU and GPU show up.

**fan-control did not pick up my changes.** Use **Apply** rather than **Save**. If fan-control's own window was open with unsaved edits, those may win; see the banner above.

**A fan does not respond.** In the motherboard's BIOS, set that fan header to PWM or DC mode rather than a preset profile, so the BIOS does not take it back.
