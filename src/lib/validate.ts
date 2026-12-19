// What fan-control would do with a configuration that it would not do as
// written: refuse to load it, quietly change a value, or ignore a link.
//
// Errors stop a save, because fan-control would not load the file at all
// (and would start with no configuration). Warnings are saved as written;
// they say what fan-control will make of them.

import { ALLOWED_INPUTS, findByName, inputsOf } from './model'
import type { Config, HardwareList, NodeKind } from './types'
import { NODE_KINDS } from './types'

export interface Issue {
  severity: 'error' | 'warning'
  message: string
  /** The item it is about, by kind and position. */
  kind?: NodeKind
  index?: number
}

const KIND_LABEL: Record<NodeKind, string> = {
  Control: 'Fan',
  Fan: 'Speed sensor',
  Temp: 'Temperature',
  CustomTemp: 'Combined temperature',
  Graph: 'Curve',
  Flat: 'Fixed speed',
  Linear: 'Linear curve',
  Target: 'Two-speed curve',
}

export function kindLabel(kind: NodeKind): string {
  return KIND_LABEL[kind]
}

const isByte = (n: number) => Number.isInteger(n) && n >= 0 && n <= 255

export function validate(config: Config, hardware?: HardwareList | null): Issue[] {
  const issues: Issue[] = []
  const add = (severity: Issue['severity'], message: string, kind?: NodeKind, index?: number) =>
    issues.push({ severity, message, kind, index })

  // Names: one namespace across every kind.
  const seen = new Map<string, { kind: NodeKind; index: number }>()
  for (const kind of NODE_KINDS) {
    config[kind].forEach((item, index) => {
      if (!item.name.trim()) {
        add('error', `A ${KIND_LABEL[kind].toLowerCase()} has no name.`, kind, index)
        return
      }
      const first = seen.get(item.name)
      if (first) {
        add(
          'error',
          `"${item.name}" is the name of two items. fan-control would rename one, and links to it could reach the wrong one.`,
          kind,
          index,
        )
      } else {
        seen.set(item.name, { kind, index })
      }
    })
  }

  // Links.
  for (const kind of NODE_KINDS) {
    config[kind].forEach((item, index) => {
      // A fan uses a curve; a curve follows a temperature.
      const [does, can] = kind === 'Control' ? ['uses', 'use'] : ['follows', 'follow']
      for (const input of inputsOf(kind, item)) {
        const target = findByName(config, input)
        if (!target) {
          add('warning', `"${item.name}" ${does} "${input}", which does not exist. fan-control will ignore the link.`, kind, index)
        } else if (!ALLOWED_INPUTS[kind].includes(target.kind)) {
          add(
            'warning',
            `"${item.name}" cannot ${can} "${input}" (a ${KIND_LABEL[target.kind].toLowerCase()}). fan-control will ignore the link.`,
            kind,
            index,
          )
        }
      }
    })
  }

  const hardwareIds = hardware
    ? {
        Control: new Set(hardware.Control.map((h) => h.id)),
        Fan: new Set(hardware.Fan.map((h) => h.id)),
        Temp: new Set(hardware.Temp.map((h) => h.id)),
      }
    : null

  config.Control.forEach((c, i) => {
    if (!c.id) add('warning', `"${c.name}" is not connected to a fan output.`, 'Control', i)
    else if (hardwareIds && !hardwareIds.Control.has(c.id))
      add('warning', `"${c.name}" uses a fan output this computer does not have (${c.id}).`, 'Control', i)
  })
  config.Temp.forEach((t, i) => {
    if (!t.id) add('warning', `"${t.name}" is not connected to a sensor.`, 'Temp', i)
    else if (hardwareIds && !hardwareIds.Temp.has(t.id))
      add('warning', `"${t.name}" uses a sensor this computer does not have (${t.id}).`, 'Temp', i)
  })
  config.Fan.forEach((f, i) => {
    if (f.id && hardwareIds && !hardwareIds.Fan.has(f.id))
      add('warning', `"${f.name}" uses a speed sensor this computer does not have (${f.id}).`, 'Fan', i)
  })
  config.CustomTemp.forEach((c, i) => {
    if (c.inputs.length === 0) add('warning', `"${c.name}" combines no temperatures, so it has no value.`, 'CustomTemp', i)
  })

  for (const [kind, list] of [['Graph', config.Graph], ['Linear', config.Linear], ['Target', config.Target]] as const) {
    list.forEach((b, i) => {
      if (!b.input) add('warning', `"${b.name}" follows no temperature, so it has no effect.`, kind, i)
    })
  }

  config.Graph.forEach((g, i) => {
    if (g.coord.length === 0) add('warning', `"${g.name}" has no points, so fan-control ignores it.`, 'Graph', i)
    const temps = new Set<number>()
    for (const c of g.coord) {
      if (!isByte(c.temp) || !isByte(c.percent)) {
        add('error', `A point of "${g.name}" is outside what fan-control accepts (whole numbers from 0 to 255).`, 'Graph', i)
        break
      }
      if (c.percent > 100) add('warning', `A point of "${g.name}" is above 100%; fan-control will use 100%.`, 'Graph', i)
      if (temps.has(c.temp)) add('warning', `"${g.name}" has two points at ${c.temp} °C; fan-control keeps one.`, 'Graph', i)
      temps.add(c.temp)
    }
  })

  config.Linear.forEach((l, i) => {
    const values = [l.minTemp, l.minSpeed, l.maxTemp, l.maxSpeed]
    if (!values.every(isByte)) add('error', `"${l.name}" has a value fan-control cannot load (whole numbers from 0 to 255).`, 'Linear', i)
    else if (values.some((v) => v > 100)) add('warning', `"${l.name}" has a value above 100; fan-control resets it.`, 'Linear', i)
    else if (l.maxTemp < l.minTemp) add('warning', `"${l.name}" ends at a lower temperature than it starts; fan-control resets both.`, 'Linear', i)
    else if (l.maxSpeed < l.minSpeed) add('warning', `"${l.name}" ends at a lower speed than it starts; fan-control resets both.`, 'Linear', i)
  })

  config.Target.forEach((t, i) => {
    const values = [t.idleTemp, t.idleSpeed, t.loadTemp, t.loadSpeed]
    if (!values.every(isByte)) add('error', `"${t.name}" has a value fan-control cannot load (whole numbers from 0 to 255).`, 'Target', i)
    else if (values.some((v) => v > 100)) add('warning', `"${t.name}" has a value above 100; fan-control resets it.`, 'Target', i)
    else if (t.idleTemp >= t.loadTemp)
      add('warning', `"${t.name}" goes back to idle speed at or above the temperature that leaves it, so it will keep switching.`, 'Target', i)
  })

  config.Flat.forEach((f, i) => {
    if (!Number.isInteger(f.value) || f.value < 0 || f.value > 65535)
      add('error', `"${f.name}" has a speed fan-control cannot load.`, 'Flat', i)
    else if (f.value > 100) add('warning', `"${f.name}" is above 100%; fan-control will use 50%.`, 'Flat', i)
  })

  return issues
}

export function issuesFor(issues: Issue[], kind: NodeKind, index: number): Issue[] {
  return issues.filter((i) => i.kind === kind && i.index === index)
}
