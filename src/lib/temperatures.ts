// Temperatures, as the interface presents them: fan-control's Temps (one
// sensor each) and CustomTemps (several combined), and the sensors in
// fan-control's hardware list that are not in the configuration yet.

import { deviceOf, groupByDevice, isUsefulTemperature, shortName } from './hardware'
import { tempForSensor, uniqueName } from './model'
import type { Config, CustomTempKind, HardwareItem, HardwareList } from './types'

export const COMBINE_KINDS: { kind: CustomTempKind; label: string; of: string }[] = [
  { kind: 'Max', label: 'Hottest', of: 'Hottest of' },
  { kind: 'Average', label: 'Average', of: 'Average of' },
  { kind: 'Min', label: 'Coolest', of: 'Coolest of' },
]

export function combineWord(kind: CustomTempKind): { label: string; of: string } {
  return COMBINE_KINDS.find((k) => k.kind === kind)!
}

export interface SourceInfo {
  name: string
  type: 'Temp' | 'CustomTemp' | 'missing'
  /** What it is, in a few words: its sensor, or what it combines. */
  detail: string
  /** Something about it needs attention. */
  problem: boolean
}

/** A temperature in the configuration, described for a list or a button. */
export function describeSource(config: Config, hardware: HardwareList | null | undefined, name: string): SourceInfo {
  const temp = config.Temp.find((t) => t.name === name)
  if (temp) {
    const sensor = hardware?.Temp.find((s) => s.id === temp.id)
    if (sensor) {
      const own = shortName(sensor)
      return { name, type: 'Temp', detail: own === name ? deviceOf(sensor) : `${own} · ${deviceOf(sensor)}`, problem: false }
    }
    if (!temp.id) return { name, type: 'Temp', detail: 'No sensor chosen', problem: true }
    if (!hardware) return { name, type: 'Temp', detail: temp.id, problem: false }
    return { name, type: 'Temp', detail: 'Sensor not on this computer', problem: true }
  }
  const custom = config.CustomTemp.find((t) => t.name === name)
  if (custom) {
    const { label, of } = combineWord(custom.kind)
    // Not repeating what a suggested name already says.
    const detail =
      custom.inputs.length === 0
        ? 'No sensors chosen yet'
        : name === suggestCombinedName(custom.kind, custom.inputs)
          ? `${label} of ${custom.inputs.length} ${custom.inputs.length === 1 ? 'sensor' : 'sensors'}`
          : `${of} ${custom.inputs.join(', ')}`
    return { name, type: 'CustomTemp', detail, problem: custom.inputs.length === 0 }
  }
  return { name, type: 'missing', detail: 'Not in this configuration', problem: true }
}

/** A sensor to use: a Temp already in the configuration, or a sensor from
 * the hardware list (which becomes a Temp when used). */
export type SensorChoice = { temp: string } | { sensor: HardwareItem }

export function choiceKey(choice: SensorChoice): string {
  return 'temp' in choice ? `t:${choice.temp}` : `s:${choice.sensor.id}`
}

/** The Temp a choice stands for, added to the configuration if needed. */
export function useChoice(config: Config, choice: SensorChoice): string {
  return 'temp' in choice ? choice.temp : tempForSensor(config, choice.sensor)
}

/** A name that says what a combination is. */
export function suggestCombinedName(kind: CustomTempKind, names: string[]): string {
  const { label, of } = combineWord(kind)
  if (names.length === 0) return label
  if (names.length <= 2) return `${of} ${names.join(' and ')}`
  return `${of} ${names.length} sensors`
}

/** The name a choice would have: its Temp's, or the sensor's own. */
export function choiceName(choice: SensorChoice): string {
  return 'temp' in choice ? choice.temp : shortName(choice.sensor)
}

/** Adds a combined temperature, and the Temps it needs. Returns its name. */
export function createCombined(config: Config, kind: CustomTempKind, choices: SensorChoice[], name: string): string {
  const inputs = choices.map((c) => useChoice(config, c))
  const finalName = uniqueName(config, name.trim() || suggestCombinedName(kind, inputs))
  config.CustomTemp.push({ name: finalName, kind, inputs })
  return finalName
}

export interface SensorEntry {
  choice: SensorChoice
  /** What the list calls it: the Temp's name, or the sensor's own. */
  name: string
  /** The sensor's own name, when the Temp is called something else. */
  sensorName?: string
}

export interface SensorGroup {
  label: string
  entries: SensorEntry[]
}

/** Every sensor a curve or a combination could follow, by device, each
 * once: under its Temp's name when the configuration has one, as the bare
 * sensor when it does not. Temps whose sensor this computer does not list
 * come first. A memory module's limits are left out unless `keep` asks for
 * one (the one a curve follows now, say). */
export function sensorChoices(
  config: Config,
  hardware: HardwareList | null | undefined,
  query = '',
  keep: (name: string) => boolean = () => false,
): SensorGroup[] {
  const sensors = hardware?.Temp ?? []
  const listed = new Set(sensors.map((s) => s.id))
  const groups: SensorGroup[] = []

  const loose = config.Temp.filter((t) => !t.id || !listed.has(t.id)).filter((t) => matches(query, t.name, t.id ?? ''))
  if (loose.length) {
    groups.push({
      label: hardware ? 'Not on this computer' : 'In this configuration',
      entries: loose.map((t) => ({ choice: { temp: t.name }, name: t.name })),
    })
  }

  for (const group of groupByDevice(sensors)) {
    const entries: SensorEntry[] = []
    for (const sensor of group.items) {
      const own = shortName(sensor)
      const temps = config.Temp.filter((t) => t.id === sensor.id)
      if (temps.length === 0) {
        if (isUsefulTemperature(sensor) && matches(query, own, group.label)) entries.push({ choice: { sensor }, name: own })
        continue
      }
      for (const t of temps) {
        if (!isUsefulTemperature(sensor) && !keep(t.name)) continue
        if (!matches(query, t.name, own, group.label)) continue
        entries.push({ choice: { temp: t.name }, name: t.name, sensorName: own === t.name ? undefined : own })
      }
    }
    if (entries.length) groups.push({ label: group.label, entries })
  }
  return groups
}

/** Whether every word of `query` appears in one of `texts`. */
export function matches(query: string, ...texts: string[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const haystack = texts.join(' ').toLowerCase()
  return words.every((w) => haystack.includes(w))
}

/** What uses a temperature: curves and combinations. */
export function temperatureUsers(config: Config, name: string): string[] {
  const users: string[] = []
  for (const list of [config.Graph, config.Linear, config.Target]) {
    for (const b of list) if (b.input === name) users.push(b.name)
  }
  for (const c of config.CustomTemp) if (c.inputs.includes(name)) users.push(c.name)
  return users
}
