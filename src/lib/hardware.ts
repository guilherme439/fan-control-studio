// Presenting fan-control's hardware list: which device each item belongs to.
//
// fan-control names hardware differently per platform. On Windows the ids
// are LibreHardwareMonitor's paths (`/lpc/nct6687d/0/control/0`,
// `/amdcpu/0/temperature/2`); on Linux they are built from lm-sensors as
// `<label>-<chip>-<file>`, and the name is `<label> <chip>`
// (`Tctl k10temp-pci-00c3`).

import type { HardwareItem } from './types'

export interface HardwareGroup {
  label: string
  items: HardwareItem[]
}

/** The device an item belongs to, in words. */
export function deviceOf(item: HardwareItem): string {
  if (item.id.startsWith('/')) return windowsDevice(item.id)
  return linuxDevice(linuxChip(item))
}

/** The item's own name, without the device it belongs to. */
export function shortName(item: HardwareItem): string {
  if (item.id.startsWith('/')) return item.name
  const chip = linuxChip(item)
  return chip && item.name.endsWith(` ${chip}`) ? item.name.slice(0, -chip.length - 1) : item.name
}

function windowsDevice(id: string): string {
  const [kind, a, b] = id.split('/').filter(Boolean)
  if (kind === 'lpc') return `Motherboard (${a ?? 'chip'})`
  if (kind === 'amdcpu' || kind === 'intelcpu' || kind === 'cpu') return 'CPU'
  if (kind === 'gpu-amd') return 'AMD GPU'
  if (kind === 'gpu-nvidia') return 'NVIDIA GPU'
  if (kind === 'gpu-intel') return 'Intel GPU'
  if (kind === 'memory') return a === 'dimm' && b ? `Memory (DIMM ${b})` : 'Memory'
  if (kind === 'ssd' || kind === 'hdd' || kind === 'nvme') return `Storage ${Number(a) + 1}`
  if (kind === 'psu') return 'Power supply'
  if (kind === 'battery') return 'Battery'
  if (kind === 'nic') return 'Network'
  return kind ?? 'Other'
}

function linuxChip(item: HardwareItem): string {
  const space = item.name.lastIndexOf(' ')
  return space >= 0 ? item.name.slice(space + 1) : ''
}

function linuxDevice(chip: string): string {
  const prefix = chip.split('-')[0] ?? ''
  if (!prefix) return 'Other'
  if (prefix === 'k10temp' || prefix === 'coretemp' || prefix === 'zenpower') return `CPU (${prefix})`
  if (prefix === 'amdgpu' || prefix === 'nouveau' || prefix === 'i915' || prefix === 'xe') return `GPU (${prefix})`
  if (prefix === 'nvme') return `NVMe (${chip})`
  if (prefix === 'drivetemp') return `Drive (${chip})`
  if (/^(nct|it8|f71|w83|asus|dell|thinkpad|gigabyte|asus_ec)/.test(prefix)) return `Motherboard (${prefix})`
  return chip
}

/** Items grouped by device, in a stable order: motherboard, CPU, GPU, the rest. */
export function groupByDevice(items: HardwareItem[]): HardwareGroup[] {
  const groups = new Map<string, HardwareItem[]>()
  for (const item of items) {
    const label = deviceOf(item)
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label)!.push(item)
  }
  const rank = (label: string) =>
    label.startsWith('Motherboard') ? 0 : label.startsWith('CPU') ? 1 : /GPU/.test(label) ? 2 : 3
  return [...groups.entries()]
    .map(([label, items]) => ({ label, items }))
    .sort((a, b) => rank(a.label) - rank(b.label) || a.label.localeCompare(b.label))
}

/** LibreHardwareMonitor lists a memory module's limits and resolution as
 * temperatures; they never change and are no use to a fan. */
export function isUsefulTemperature(item: HardwareItem): boolean {
  return !/\/memory\//.test(item.id) || !/(Limit|Resolution)$/.test(item.name)
}

export function describeHardware(item: HardwareItem): string {
  return `${shortName(item)} · ${deviceOf(item)}`
}
