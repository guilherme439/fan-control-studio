import { describe, expect, it } from 'vitest'
import { toPart } from './hardware'

const device = (name: string, id: string) => toPart({ name, id }).device

describe('devices', () => {
  it('names Windows (LibreHardwareMonitor) devices', () => {
    expect(device('CPU Fan', '/lpc/nct6687d/0/control/0')).toBe('Motherboard (nct6687d)')
    expect(device('Core (Tctl/Tdie)', '/amdcpu/0/temperature/2')).toBe('CPU')
    expect(device('GPU Hot Spot', '/gpu-amd/5/temperature/7')).toBe('AMD GPU')
    expect(device('DIMM #1', '/memory/dimm/1/temperature/0')).toBe('Memory (DIMM 1)')
    expect(device('Temperature', '/ssd/0/temperature/0')).toBe('Storage 1')
  })

  it('names Linux (lm-sensors) devices', () => {
    expect(device('Tctl k10temp-pci-00c3', 'Tctl-k10temp-pci-00c3-temp1_input')).toBe('CPU (k10temp)')
    expect(device('pwm2 nct6798-isa-0290', 'pwm2-nct6798-isa-0290-pwm2')).toBe('Motherboard (nct6798)')
    expect(device('edge amdgpu-pci-0300', 'edge-amdgpu-pci-0300-temp1_input')).toBe('GPU (amdgpu)')
    expect(device('Composite nvme-pci-0100', 'Composite-nvme-pci-0100-temp1_input')).toBe('NVMe (nvme-pci-0100)')
  })

  it('sorts each device into its kind', () => {
    expect(toPart({ name: 'CPU Fan', id: '/lpc/nct6687d/0/control/0' }).deviceKind).toBe('motherboard')
    expect(toPart({ name: 'Tctl k10temp-pci-00c3', id: 'Tctl-k10temp-pci-00c3-temp1_input' }).deviceKind).toBe('cpu')
    expect(toPart({ name: 'GPU Core', id: '/gpu-nvidia/0/temperature/0' }).deviceKind).toBe('gpu')
    expect(toPart({ name: 'Temperature', id: '/ssd/0/temperature/0' }).deviceKind).toBe('other')
  })
})

describe('short names', () => {
  it('drops the Linux chip from the name', () => {
    expect(toPart({ name: 'TSI0_TEMP nct6798-isa-0290', id: 'TSI0_TEMP-nct6798-isa-0290-temp11_input' }).shortName).toBe('TSI0_TEMP')
    expect(toPart({ name: 'GPU Core', id: '/gpu-amd/5/temperature/0' }).shortName).toBe('GPU Core')
  })
})

describe('constant readings', () => {
  it("are a memory module's limits and resolution", () => {
    expect(toPart({ name: 'DIMM #1', id: '/memory/dimm/1/temperature/0' }).constant).toBe(false)
    expect(toPart({ name: 'Thermal Sensor High Limit', id: '/memory/dimm/1/temperature/3' }).constant).toBe(true)
    expect(toPart({ name: 'Temperature Sensor Resolution', id: '/memory/dimm/1/temperature/1' }).constant).toBe(true)
    expect(toPart({ name: 'High Limit', id: 'x-nct6798-isa-0290-temp1_input' }).constant).toBe(false)
  })
})
