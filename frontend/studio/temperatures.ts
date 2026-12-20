// Temperatures as the studio lists them: the configuration's sensor and
// combined temperatures, and the hardware sensors it does not use yet.

import type { Combine, HardwarePart, Hardware, SensorTemperature, StudioConfig, Temperature } from './config'
import { groupByDevice } from './hardware'
import { uniqueName } from './names'

export const COMBINES: { combine: Combine; label: string; of: string }[] = [
  { combine: 'hottest', label: 'Hottest', of: 'Hottest of' },
  { combine: 'average', label: 'Average', of: 'Average of' },
  { combine: 'coolest', label: 'Coolest', of: 'Coolest of' },
]

export function combineWords(combine: Combine): { label: string; of: string } {
  return COMBINES.find((entry) => entry.combine === combine)!
}

export interface TemperatureInfo {
  name: string
  type: Temperature['type'] | 'missing'
  /** What it is, in a few words: its sensor, or what it combines. */
  detail: string
  /** Something about it needs attention. */
  problem: boolean
}

export function findTemperature(config: StudioConfig, name: string): Temperature | undefined {
  return config.temperatures.find((temperature) => temperature.name === name)
}

export function sensorTemperatures(config: StudioConfig): SensorTemperature[] {
  return config.temperatures.filter((temperature) => temperature.type === 'sensor')
}

/** A temperature of the configuration, described for a list or a button. */
export function describeTemperature(config: StudioConfig, hardware: Hardware | null, name: string): TemperatureInfo {
  const temperature = findTemperature(config, name)
  if (!temperature) return { name, type: 'missing', detail: 'Not in this configuration', problem: true }

  if (temperature.type === 'sensor') {
    const sensor = hardware?.temperatureSensors.find((part) => part.id === temperature.sensor)
    if (sensor) {
      const detail = sensor.shortName === name ? sensor.device : `${sensor.shortName} · ${sensor.device}`
      return { name, type: 'sensor', detail, problem: false }
    }
    if (!temperature.sensor) return { name, type: 'sensor', detail: 'No sensor chosen', problem: true }
    if (!hardware) return { name, type: 'sensor', detail: temperature.sensor, problem: false }
    return { name, type: 'sensor', detail: 'Sensor not on this computer', problem: true }
  }

  const { label, of } = combineWords(temperature.combine)
  const count = temperature.of.length
  const namesItself = name === suggestCombinedName(temperature.combine, temperature.of)
  let detail: string
  if (count === 0) detail = 'No sensors chosen yet'
  else if (namesItself) detail = `${label} of ${count} ${count === 1 ? 'sensor' : 'sensors'}`
  else detail = `${of} ${temperature.of.join(', ')}`
  return { name, type: 'combined', detail, problem: count === 0 }
}

/** A name that says what a combination is. */
export function suggestCombinedName(combine: Combine, names: string[]): string {
  const { label, of } = combineWords(combine)
  if (names.length === 0) return label
  if (names.length <= 2) return `${of} ${names.join(' and ')}`
  return `${of} ${names.length} sensors`
}

/** The configuration's temperature for a hardware sensor, added if it has none. */
export function temperatureForSensor(config: StudioConfig, sensor: HardwarePart): string {
  const existing = sensorTemperatures(config).find((temperature) => temperature.sensor === sensor.id)
  if (existing) return existing.name
  const name = uniqueName(config, sensor.name)
  config.temperatures.push({ type: 'sensor', name, sensor: sensor.id })
  return name
}

/** A sensor to use: a temperature already in the configuration, or a hardware
 * sensor, which becomes a temperature when used. */
export type SensorChoice = { temperature: string } | { sensor: HardwarePart }

export function choiceKey(choice: SensorChoice): string {
  return 'temperature' in choice ? `t:${choice.temperature}` : `s:${choice.sensor.id}`
}

/** The name a choice goes by: its temperature's, or the sensor's own. */
export function choiceName(choice: SensorChoice): string {
  return 'temperature' in choice ? choice.temperature : choice.sensor.shortName
}

/** The temperature a choice stands for, added to the configuration if needed. */
export function useChoice(config: StudioConfig, choice: SensorChoice): string {
  return 'temperature' in choice ? choice.temperature : temperatureForSensor(config, choice.sensor)
}

/** Adds a combined temperature, and the sensor temperatures it needs. Returns its name. */
export function createCombined(config: StudioConfig, combine: Combine, choices: SensorChoice[], name: string): string {
  const of = choices.map((choice) => useChoice(config, choice))
  const finalName = uniqueName(config, name.trim() || suggestCombinedName(combine, of))
  config.temperatures.push({ type: 'combined', name: finalName, combine, of })
  return finalName
}

export interface SensorEntry {
  choice: SensorChoice
  /** What the list calls it: its temperature's name, or the sensor's own. */
  name: string
  /** The sensor's own name, when its temperature is called something else. */
  sensorName?: string
}

export interface SensorGroup {
  label: string
  entries: SensorEntry[]
}

/** The label of the group listing temperatures whose sensor this computer does not have. */
export const NOT_ON_THIS_COMPUTER = 'Not on this computer'
/** The label of the group listing the configuration's temperatures, when there is no hardware list. */
export const IN_THIS_CONFIGURATION = 'In this configuration'

/** Every sensor a curve or a combination could follow, by device, each once:
 * under its temperature's name when the configuration has one, as the bare
 * sensor when it does not. Temperatures whose sensor this computer does not
 * have come first. Constant readings are left out, except those `keep` asks
 * for, such as the one a curve follows. */
export function sensorChoices(
  config: StudioConfig,
  hardware: Hardware | null,
  query = '',
  keep: (name: string) => boolean = () => false,
): SensorGroup[] {
  const sensors = hardware?.temperatureSensors ?? []
  const listed = new Set(sensors.map((sensor) => sensor.id))
  const temperatures = sensorTemperatures(config)
  const groups: SensorGroup[] = []

  const unlisted = temperatures
    .filter((temperature) => !temperature.sensor || !listed.has(temperature.sensor))
    .filter((temperature) => matches(query, temperature.name, temperature.sensor ?? ''))
  if (unlisted.length) {
    groups.push({
      label: hardware ? NOT_ON_THIS_COMPUTER : IN_THIS_CONFIGURATION,
      entries: unlisted.map((temperature) => ({ choice: { temperature: temperature.name }, name: temperature.name })),
    })
  }

  for (const group of groupByDevice(sensors)) {
    const entries: SensorEntry[] = []
    for (const sensor of group.parts) {
      const own = sensor.shortName
      const reading = temperatures.filter((temperature) => temperature.sensor === sensor.id)
      if (reading.length === 0) {
        if (!sensor.constant && matches(query, own, group.label)) entries.push({ choice: { sensor }, name: own })
        continue
      }
      for (const temperature of reading) {
        if (sensor.constant && !keep(temperature.name)) continue
        if (!matches(query, temperature.name, own, group.label)) continue
        const sensorName = own === temperature.name ? undefined : own
        entries.push({ choice: { temperature: temperature.name }, name: temperature.name, sensorName })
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
  return words.every((word) => haystack.includes(word))
}

/** The names of the curves and combined temperatures that follow a temperature. */
export function temperatureUsers(config: StudioConfig, name: string): string[] {
  const curves = config.curves.filter((curve) => curve.shape !== 'fixed' && curve.temperature === name)
  const combined = config.temperatures.filter((temperature) => temperature.type === 'combined' && temperature.of.includes(name))
  return [...curves, ...combined].map((item) => item.name)
}
