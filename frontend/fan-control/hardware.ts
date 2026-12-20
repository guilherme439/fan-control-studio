// fan-control's hardware list, as the studio presents it.
//
// fan-control names hardware differently per platform. On Windows the ids are
// LibreHardwareMonitor's paths (`/lpc/nct6687d/0/control/0`,
// `/amdcpu/0/temperature/2`). On Linux they are built from lm-sensors as
// `<label>-<chip>-<file>`, and the name is `<label> <chip>`
// (`Tctl k10temp-pci-00c3`).

import type { DeviceKind, Hardware, HardwarePart } from '../studio/config'
import type { HardwareItem, HardwareList } from './schema'

export function toHardware(list: HardwareList): Hardware {
  return {
    outputs: list.Control.map(toPart),
    speedSensors: list.Fan.map(toPart),
    temperatureSensors: list.Temp.map(toPart),
  }
}

export function toPart(item: HardwareItem): HardwarePart {
  const device = isWindowsId(item.id) ? windowsDevice(item.id) : linuxDevice(linuxChip(item))
  return {
    id: item.id,
    name: item.name,
    shortName: shortName(item),
    device: device.label,
    deviceKind: device.kind,
    constant: isConstant(item),
  }
}

interface Device {
  label: string
  kind: DeviceKind
}

function isWindowsId(id: string): boolean {
  return id.startsWith('/')
}

function shortName(item: HardwareItem): string {
  if (isWindowsId(item.id)) return item.name
  const chip = linuxChip(item)
  const endsWithChip = chip !== '' && item.name.endsWith(` ${chip}`)
  return endsWithChip ? item.name.slice(0, -chip.length - 1) : item.name
}

function windowsDevice(id: string): Device {
  const [kind, first, second] = id.split('/').filter(Boolean)
  switch (kind) {
    case 'lpc':
      return { label: `Motherboard (${first ?? 'chip'})`, kind: 'motherboard' }
    case 'amdcpu':
    case 'intelcpu':
    case 'cpu':
      return { label: 'CPU', kind: 'cpu' }
    case 'gpu-amd':
      return { label: 'AMD GPU', kind: 'gpu' }
    case 'gpu-nvidia':
      return { label: 'NVIDIA GPU', kind: 'gpu' }
    case 'gpu-intel':
      return { label: 'Intel GPU', kind: 'gpu' }
    case 'memory':
      return { label: first === 'dimm' && second ? `Memory (DIMM ${second})` : 'Memory', kind: 'other' }
    case 'ssd':
    case 'hdd':
    case 'nvme':
      return { label: `Storage ${Number(first) + 1}`, kind: 'other' }
    case 'psu':
      return { label: 'Power supply', kind: 'other' }
    case 'battery':
      return { label: 'Battery', kind: 'other' }
    case 'nic':
      return { label: 'Network', kind: 'other' }
    default:
      return { label: kind ?? 'Other', kind: 'other' }
  }
}

function linuxChip(item: HardwareItem): string {
  const space = item.name.lastIndexOf(' ')
  return space >= 0 ? item.name.slice(space + 1) : ''
}

const LINUX_CPU_DRIVERS = ['k10temp', 'coretemp', 'zenpower']
const LINUX_GPU_DRIVERS = ['amdgpu', 'nouveau', 'i915', 'xe']
const LINUX_MOTHERBOARD_DRIVERS = /^(nct|it8|f71|w83|asus|dell|thinkpad|gigabyte|asus_ec)/

function linuxDevice(chip: string): Device {
  const driver = chip.split('-')[0] ?? ''
  if (!driver) return { label: 'Other', kind: 'other' }
  if (LINUX_CPU_DRIVERS.includes(driver)) return { label: `CPU (${driver})`, kind: 'cpu' }
  if (LINUX_GPU_DRIVERS.includes(driver)) return { label: `GPU (${driver})`, kind: 'gpu' }
  if (driver === 'nvme') return { label: `NVMe (${chip})`, kind: 'other' }
  if (driver === 'drivetemp') return { label: `Drive (${chip})`, kind: 'other' }
  if (LINUX_MOTHERBOARD_DRIVERS.test(driver)) return { label: `Motherboard (${driver})`, kind: 'motherboard' }
  return { label: chip, kind: 'other' }
}

/** LibreHardwareMonitor lists a memory module's limits and resolution as
 * temperatures, which never change. */
function isConstant(item: HardwareItem): boolean {
  return /\/memory\//.test(item.id) && /(Limit|Resolution)$/.test(item.name)
}
