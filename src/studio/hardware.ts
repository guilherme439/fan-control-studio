// The computer's hardware, as the studio lists it and starts configurations from.

import { emptyConfig, type DeviceKind, type Hardware, type HardwarePart, type StudioConfig } from './config'
import { uniqueName } from './names'

export interface DeviceGroup {
  label: string
  parts: HardwarePart[]
}

const DEVICE_ORDER: DeviceKind[] = ['motherboard', 'cpu', 'gpu', 'other']

/** Parts grouped by device: motherboards, then CPUs, then GPUs, then the rest, each in alphabetical order. */
export function groupByDevice(parts: HardwarePart[]): DeviceGroup[] {
  const groups = new Map<string, { kind: DeviceKind; parts: HardwarePart[] }>()
  for (const part of parts) {
    const group = groups.get(part.device) ?? { kind: part.deviceKind, parts: [] }
    group.parts.push(part)
    groups.set(part.device, group)
  }
  const rank = (kind: DeviceKind) => DEVICE_ORDER.indexOf(kind)
  return [...groups.entries()]
    .sort(([labelA, a], [labelB, b]) => rank(a.kind) - rank(b.kind) || labelA.localeCompare(labelB))
    .map(([label, group]) => ({ label, parts: group.parts }))
}

/** A starting configuration: every fan output, left to the motherboard, and
 * every fan speed sensor, for fan-control's own window to show. */
export function configFromHardware(hardware: Hardware | null): StudioConfig {
  const config = emptyConfig()
  if (!hardware) return config
  for (const output of hardware.outputs) {
    config.fans.push({ name: uniqueName(config, output.name), output: output.id, driven: false })
  }
  for (const sensor of hardware.speedSensors) {
    config.speedSensors.push({ name: uniqueName(config, `${sensor.name} speed`), sensor: sensor.id })
  }
  return config
}
