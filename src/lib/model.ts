// Operations on a fan-control configuration.
//
// fan-control links its items by name: a Control names the behavior it
// follows, a behavior names its temperature, a CustomTemp names the
// temperatures it combines. Names are one namespace across every kind. These
// functions keep those links whole: renaming an item renames the links to
// it, removing one removes them.
//
// They change the configuration in place (the interface's state is reactive,
// and its undo history keeps snapshots).

import type {
  Behavior,
  BehaviorKind,
  Config,
  Control,
  CustomTemp,
  Flat,
  Graph,
  HardwareItem,
  HardwareList,
  Linear,
  NodeKind,
  Target,
  Temp,
} from './types'
import { NODE_KINDS } from './types'

export interface NodeRef {
  kind: NodeKind
  index: number
}

/** Which kinds each kind may take its input from (fan-control's `allowed_dep`). */
export const ALLOWED_INPUTS: Record<NodeKind, NodeKind[]> = {
  Control: ['Flat', 'Graph', 'Target', 'Linear'],
  Graph: ['Temp', 'CustomTemp'],
  Linear: ['Temp', 'CustomTemp'],
  Target: ['Temp', 'CustomTemp'],
  CustomTemp: ['Temp'],
  Fan: [],
  Temp: [],
  Flat: [],
}

/** The order fan-control adds items in when it loads a file. A link to a
 * name two items share resolves to the first in this order. */
const LOAD_ORDER: NodeKind[] = ['Fan', 'Temp', 'CustomTemp', 'Flat', 'Linear', 'Target', 'Graph', 'Control']

export function emptyConfig(): Config {
  return { Control: [], Fan: [], Temp: [], CustomTemp: [], Graph: [], Flat: [], Linear: [], Target: [] }
}

/** A configuration with every list present, whatever the file left out. */
export function completeConfig(config: Partial<Config>): Config {
  return { ...emptyConfig(), ...config } as Config
}

export function itemAt(config: Config, ref: NodeRef): { name: string } {
  return config[ref.kind][ref.index]
}

export function allNames(config: Config): string[] {
  return NODE_KINDS.flatMap((kind) => config[kind].map((item) => item.name))
}

export function isNameTaken(config: Config, name: string, except?: NodeRef): boolean {
  return NODE_KINDS.some((kind) =>
    config[kind].some((item, index) => item.name === name && !(except && except.kind === kind && except.index === index)),
  )
}

/** `base`, or `base 2`, `base 3`... whichever is free. */
export function uniqueName(config: Config, base: string): string {
  const stem = base.trim() || 'Unnamed'
  if (!isNameTaken(config, stem)) return stem
  for (let n = 2; ; n++) {
    const candidate = `${stem} ${n}`
    if (!isNameTaken(config, candidate)) return candidate
  }
}

/** The item a link to `name` reaches, as fan-control resolves it. */
export function findByName(config: Config, name: string): NodeRef | undefined {
  for (const kind of LOAD_ORDER) {
    const index = config[kind].findIndex((item) => item.name === name)
    if (index >= 0) return { kind, index }
  }
  return undefined
}

/** The names an item links to. */
export function inputsOf(kind: NodeKind, item: object): string[] {
  if (kind === 'CustomTemp') return [...(item as CustomTemp).inputs]
  const input = (item as { input?: string }).input
  return ALLOWED_INPUTS[kind].length > 0 && input ? [input] : []
}

/** Every item that links to `name`. */
export function usersOf(config: Config, name: string): NodeRef[] {
  const users: NodeRef[] = []
  for (const kind of NODE_KINDS) {
    config[kind].forEach((item, index) => {
      if (inputsOf(kind, item).includes(name)) users.push({ kind, index })
    })
  }
  return users
}

/** Renames an item and every link to it. */
export function renameNode(config: Config, ref: NodeRef, newName: string): void {
  const item = itemAt(config, ref)
  const oldName = item.name
  if (oldName === newName) return
  // Links follow the item only if they meant it: with a duplicate name they
  // may have meant the other one, and then they stay.
  const meant = findByName(config, oldName)
  const followsThis = meant && meant.kind === ref.kind && meant.index === ref.index
  item.name = newName
  if (!followsThis) return
  replaceLinks(config, oldName, newName)
}

/** Removes an item and every link to it. */
export function removeNode(config: Config, ref: NodeRef): void {
  const name = itemAt(config, ref).name
  config[ref.kind].splice(ref.index, 1)
  if (!isNameTaken(config, name)) replaceLinks(config, name, undefined)
}

function replaceLinks(config: Config, from: string, to: string | undefined): void {
  for (const kind of NODE_KINDS) {
    for (const item of config[kind] as object[]) {
      if (kind === 'CustomTemp') {
        const custom = item as CustomTemp
        custom.inputs = custom.inputs.flatMap((n) => (n === from ? (to === undefined ? [] : [to]) : [n]))
      } else if ('input' in item && (item as { input?: string }).input === from) {
        if (to === undefined) delete (item as { input?: string }).input
        else (item as { input?: string }).input = to
      }
    }
  }
}

/** A new behavior with a reasonable starting shape. */
export function newBehavior(kind: BehaviorKind, name: string): Behavior {
  switch (kind) {
    case 'Graph':
      return {
        name,
        coord: [
          { temp: 30, percent: 20 },
          { temp: 50, percent: 35 },
          { temp: 70, percent: 70 },
          { temp: 85, percent: 100 },
        ],
      } satisfies Graph
    case 'Linear':
      return { name, minTemp: 40, minSpeed: 20, maxTemp: 80, maxSpeed: 100 } satisfies Linear
    case 'Target':
      return { name, idleTemp: 40, idleSpeed: 20, loadTemp: 70, loadSpeed: 100 } satisfies Target
    case 'Flat':
      return { name, value: 50 } satisfies Flat
  }
}

export const BEHAVIOR_LABELS: Record<BehaviorKind, string> = {
  Graph: 'Curve',
  Linear: 'Linear',
  Target: 'Two-speed',
  Flat: 'Fixed speed',
}

export function addBehavior(config: Config, kind: BehaviorKind): NodeRef {
  const base = { Graph: 'New curve', Linear: 'New linear curve', Target: 'New two-speed curve', Flat: 'Fixed speed' }[kind]
  const behavior = newBehavior(kind, uniqueName(config, base))
  ;(config[kind] as Behavior[]).push(behavior)
  return { kind, index: config[kind].length - 1 }
}

export function duplicateBehavior(config: Config, ref: NodeRef): NodeRef {
  // A plain copy, whether or not the item is a reactive proxy.
  const copy = JSON.parse(JSON.stringify(itemAt(config, ref))) as Behavior
  copy.name = uniqueName(config, `${copy.name} copy`)
  ;(config[ref.kind] as Behavior[]).splice(ref.index + 1, 0, copy)
  return { kind: ref.kind, index: ref.index + 1 }
}

/** A Linear as the Graph that behaves the same: its two points. */
export function linearToGraph(linear: Linear): Graph {
  const coord = [{ temp: linear.minTemp, percent: linear.minSpeed }]
  if (linear.maxTemp !== linear.minTemp) coord.push({ temp: linear.maxTemp, percent: linear.maxSpeed })
  // With both temperatures the same, a Linear is a step: its start speed up
  // to that temperature, its end speed above it. Two points at one
  // temperature would collapse into one, so the end goes a degree higher
  // (at 255 °C there is no higher: the start speed is all it ever runs).
  else if (linear.maxTemp < 255) coord.push({ temp: linear.maxTemp + 1, percent: linear.maxSpeed })
  const graph: Graph = { name: linear.name, coord }
  if (linear.input) graph.input = linear.input
  return graph
}

/** Replaces a Linear with the Graph that behaves the same, keeping its name
 * and everything linked to it. */
export function convertLinearToGraph(config: Config, index: number): NodeRef {
  const [linear] = config.Linear.splice(index, 1)
  config.Graph.push(linearToGraph(linear))
  return { kind: 'Graph', index: config.Graph.length - 1 }
}

/** The configuration's Temp for a hardware sensor, added if it has none. */
export function tempForSensor(config: Config, sensor: HardwareItem): string {
  const existing = config.Temp.find((t) => t.id === sensor.id)
  if (existing) return existing.name
  const temp: Temp = { name: uniqueName(config, sensor.name), id: sensor.id }
  config.Temp.push(temp)
  return temp.name
}

/** A Control for a hardware fan output, not yet driving it. */
export function addControl(config: Config, output: HardwareItem): NodeRef {
  const control: Control = { name: uniqueName(config, output.name), id: output.id, active: true }
  config.Control.push(control)
  return { kind: 'Control', index: config.Control.length - 1 }
}

/** Moves the fan at `from` to position `to` in the list, which is the order
 * fan-control's file and this editor show them in. */
export function moveControl(config: Config, from: number, to: number) {
  const [control] = config.Control.splice(from, 1)
  config.Control.splice(to, 0, control)
}

/** A starting configuration: every fan output listed and left alone, and
 * every fan speed sensor, for fan-control's own window to show. */
export function configFromHardware(hardware: HardwareList | null | undefined): Config {
  const config = emptyConfig()
  if (!hardware) return config
  for (const output of hardware.Control) {
    config.Control.push({ name: uniqueName(config, output.name), id: output.id, active: false })
  }
  for (const fan of hardware.Fan) {
    config.Fan.push({ name: uniqueName(config, `${fan.name} speed`), id: fan.id })
  }
  return config
}

/** Behaviors in display order, each with where it lives. */
export function behaviors(config: Config): { ref: NodeRef; item: Behavior }[] {
  const kinds: BehaviorKind[] = ['Graph', 'Linear', 'Target', 'Flat']
  return kinds.flatMap((kind) =>
    (config[kind] as Behavior[]).map((item, index) => ({ ref: { kind, index } as NodeRef, item })),
  )
}

export function isBehaviorKind(kind: NodeKind): kind is BehaviorKind {
  return kind === 'Graph' || kind === 'Linear' || kind === 'Target' || kind === 'Flat'
}
