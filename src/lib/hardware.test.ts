import { describe, expect, it } from 'vitest'
import { deviceOf, groupByDevice, isUsefulTemperature, shortName } from './hardware'

describe('deviceOf', () => {
  it('names Windows (LibreHardwareMonitor) devices', () => {
    expect(deviceOf({ name: 'CPU Fan', id: '/lpc/nct6687d/0/control/0' })).toBe('Motherboard (nct6687d)')
    expect(deviceOf({ name: 'Core (Tctl/Tdie)', id: '/amdcpu/0/temperature/2' })).toBe('CPU')
    expect(deviceOf({ name: 'GPU Hot Spot', id: '/gpu-amd/5/temperature/7' })).toBe('AMD GPU')
    expect(deviceOf({ name: 'DIMM #1', id: '/memory/dimm/1/temperature/0' })).toBe('Memory (DIMM 1)')
    expect(deviceOf({ name: 'Temperature', id: '/ssd/0/temperature/0' })).toBe('Storage 1')
  })

  it('names Linux (lm-sensors) devices', () => {
    expect(deviceOf({ name: 'Tctl k10temp-pci-00c3', id: 'Tctl-k10temp-pci-00c3-temp1_input' })).toBe('CPU (k10temp)')
    expect(deviceOf({ name: 'pwm2 nct6798-isa-0290', id: 'pwm2-nct6798-isa-0290-pwm2' })).toBe('Motherboard (nct6798)')
    expect(deviceOf({ name: 'edge amdgpu-pci-0300', id: 'edge-amdgpu-pci-0300-temp1_input' })).toBe('GPU (amdgpu)')
    expect(deviceOf({ name: 'Composite nvme-pci-0100', id: 'Composite-nvme-pci-0100-temp1_input' })).toBe('NVMe (nvme-pci-0100)')
  })
})

describe('shortName', () => {
  it('drops the Linux chip from the name', () => {
    expect(shortName({ name: 'TSI0_TEMP nct6798-isa-0290', id: 'TSI0_TEMP-nct6798-isa-0290-temp11_input' })).toBe('TSI0_TEMP')
    expect(shortName({ name: 'GPU Core', id: '/gpu-amd/5/temperature/0' })).toBe('GPU Core')
  })
})

describe('groupByDevice', () => {
  it('puts the motherboard first, then the CPU, then GPUs', () => {
    const groups = groupByDevice([
      { name: 'Temperature', id: '/ssd/0/temperature/0' },
      { name: 'GPU Core', id: '/gpu-amd/5/temperature/0' },
      { name: 'Core (Tctl/Tdie)', id: '/amdcpu/0/temperature/2' },
      { name: 'CPU', id: '/lpc/nct6687d/0/temperature/0' },
      { name: 'System', id: '/lpc/nct6687d/0/temperature/1' },
    ])
    expect(groups.map((g) => [g.label, g.items.length])).toEqual([
      ['Motherboard (nct6687d)', 2],
      ['CPU', 1],
      ['AMD GPU', 1],
      ['Storage 1', 1],
    ])
  })
})

describe('isUsefulTemperature', () => {
  it("leaves out a memory module's fixed limits", () => {
    expect(isUsefulTemperature({ name: 'DIMM #1', id: '/memory/dimm/1/temperature/0' })).toBe(true)
    expect(isUsefulTemperature({ name: 'Thermal Sensor High Limit', id: '/memory/dimm/1/temperature/3' })).toBe(false)
    expect(isUsefulTemperature({ name: 'Temperature Sensor Resolution', id: '/memory/dimm/1/temperature/1' })).toBe(false)
    expect(isUsefulTemperature({ name: 'High Limit', id: 'x-nct6798-isa-0290-temp1_input' })).toBe(true)
  })
})
