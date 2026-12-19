import { describe, expect, it } from 'vitest'
import { emptyConfig } from './model'
import {
  createCombined,
  describeSource,
  matches,
  sensorChoices,
  suggestCombinedName,
  temperatureUsers,
  useChoice,
} from './temperatures'
import type { HardwareList } from './types'

const hardware: HardwareList = {
  Control: [],
  Fan: [],
  Temp: [
    { name: 'Core (Tctl/Tdie)', id: '/amdcpu/0/temperature/2' },
    { name: 'GPU Core', id: '/gpu-amd/5/temperature/0' },
    { name: 'GPU Hot Spot', id: '/gpu-amd/5/temperature/7' },
    { name: 'Thermal Sensor High Limit', id: '/memory/dimm/1/temperature/3' },
  ],
}

function config() {
  const c = emptyConfig()
  c.Temp.push({ name: 'CPU temp', id: '/amdcpu/0/temperature/2' })
  return c
}

describe('describeSource', () => {
  it('describes a sensor, a combination and a missing one', () => {
    const c = config()
    c.CustomTemp.push({ name: 'Hottest', kind: 'Max', inputs: ['CPU temp', 'GPU'] })
    expect(describeSource(c, hardware, 'CPU temp')).toMatchObject({ type: 'Temp', detail: 'Core (Tctl/Tdie) · CPU', problem: false })
    expect(describeSource(c, hardware, 'Hottest')).toMatchObject({ type: 'CustomTemp', detail: 'Hottest of CPU temp, GPU' })
    expect(describeSource(c, hardware, 'Nope')).toMatchObject({ type: 'missing', problem: true })
  })

  it("does not repeat a sensor's own name, or what a suggested name already says", () => {
    const c = emptyConfig()
    c.Temp.push({ name: 'GPU Core', id: '/gpu-amd/5/temperature/0' }, { name: 'Unlinked' })
    c.CustomTemp.push(
      { name: 'Hottest of GPU Core and Unlinked', kind: 'Max', inputs: ['GPU Core', 'Unlinked'] },
      { name: 'Empty', kind: 'Average', inputs: [] },
    )
    expect(describeSource(c, hardware, 'GPU Core').detail).toBe('AMD GPU')
    expect(describeSource(c, hardware, 'Unlinked')).toMatchObject({ detail: 'No sensor chosen', problem: true })
    expect(describeSource(c, hardware, 'Hottest of GPU Core and Unlinked').detail).toBe('Hottest of 2 sensors')
    expect(describeSource(c, hardware, 'Empty')).toMatchObject({ type: 'CustomTemp', detail: 'No sensors chosen yet', problem: true })
  })

  it('says when a sensor is not on this computer, but only when it knows', () => {
    const c = emptyConfig()
    c.Temp.push({ name: 'Linux CPU', id: 'Tctl-k10temp-pci-00c3-temp1_input' })
    expect(describeSource(c, hardware, 'Linux CPU')).toMatchObject({ detail: 'Sensor not on this computer', problem: true })
    expect(describeSource(c, null, 'Linux CPU')).toMatchObject({ detail: 'Tctl-k10temp-pci-00c3-temp1_input', problem: false })
  })
})

describe('suggestCombinedName', () => {
  it('names what it combines', () => {
    expect(suggestCombinedName('Max', [])).toBe('Hottest')
    expect(suggestCombinedName('Max', ['CPU temp', 'GPU Core'])).toBe('Hottest of CPU temp and GPU Core')
    expect(suggestCombinedName('Average', ['a', 'b', 'c'])).toBe('Average of 3 sensors')
  })
})

describe('useChoice', () => {
  it('adds a sensor to the configuration once, however often it is chosen', () => {
    const c = config()
    const sensor = { sensor: hardware.Temp[1] }
    expect(useChoice(c, sensor)).toBe('GPU Core')
    expect(useChoice(c, sensor)).toBe('GPU Core')
    expect(useChoice(c, { temp: 'CPU temp' })).toBe('CPU temp')
    expect(c.Temp.map((t) => t.name)).toEqual(['CPU temp', 'GPU Core'])
  })
})

describe('createCombined', () => {
  it('adds the sensors it needs, and a free name', () => {
    const c = config()
    const name = createCombined(c, 'Max', [{ temp: 'CPU temp' }, { sensor: hardware.Temp[1] }], '')
    expect(name).toBe('Hottest of CPU temp and GPU Core')
    expect(c.Temp.map((t) => t.name)).toEqual(['CPU temp', 'GPU Core'])
    expect(c.CustomTemp).toEqual([{ name, kind: 'Max', inputs: ['CPU temp', 'GPU Core'] }])
    expect(createCombined(c, 'Max', [{ temp: 'CPU temp' }, { temp: 'GPU Core' }], '')).toBe('Hottest of CPU temp and GPU Core 2')
  })

  it('keeps a name given by hand, trimmed, made free if something has it', () => {
    const c = config()
    expect(createCombined(c, 'Average', [{ temp: 'CPU temp' }], '  CPU temp  ')).toBe('CPU temp 2')
    expect(createCombined(c, 'Min', [{ temp: 'CPU temp' }], '   ')).toBe('Coolest of CPU temp')
  })
})

describe('sensorChoices', () => {
  it("lists each sensor once by device, under its temperature's name if it has one, without a memory module's limits", () => {
    const groups = sensorChoices(config(), hardware)
    expect(groups.map((g) => [g.label, g.entries.map((e) => e.name)])).toEqual([
      ['CPU', ['CPU temp']],
      ['AMD GPU', ['GPU Core', 'GPU Hot Spot']],
    ])
    expect(groups[0].entries[0]).toEqual({ choice: { temp: 'CPU temp' }, name: 'CPU temp', sensorName: 'Core (Tctl/Tdie)' })
    expect(groups[1].entries[0].choice).toEqual({ sensor: hardware.Temp[1] })
  })

  it('keeps a memory limit the configuration uses only when asked to', () => {
    const c = config()
    c.Temp.push({ name: 'DIMM limit', id: '/memory/dimm/1/temperature/3' })
    expect(sensorChoices(c, hardware).some((g) => g.label.startsWith('Memory'))).toBe(false)
    expect(sensorChoices(c, hardware, '', (name) => name === 'DIMM limit').at(-1)?.entries.map((e) => e.name)).toEqual(['DIMM limit'])
  })

  it('puts temperatures whose sensor is not listed first', () => {
    const c = config()
    c.Temp.push({ name: 'Linux CPU', id: 'Tctl-k10temp-pci-00c3-temp1_input' })
    expect(sensorChoices(c, hardware)[0]).toEqual({ label: 'Not on this computer', entries: [{ choice: { temp: 'Linux CPU' }, name: 'Linux CPU' }] })
    expect(sensorChoices(c, null).map((g) => [g.label, g.entries.length])).toEqual([['In this configuration', 2]])
  })

  it('lists every temperature that reads the same sensor', () => {
    const c = config()
    c.Temp.push({ name: 'CPU again', id: '/amdcpu/0/temperature/2' })
    expect(sensorChoices(c, hardware)[0]).toEqual({
      label: 'CPU',
      entries: [
        { choice: { temp: 'CPU temp' }, name: 'CPU temp', sensorName: 'Core (Tctl/Tdie)' },
        { choice: { temp: 'CPU again' }, name: 'CPU again', sensorName: 'Core (Tctl/Tdie)' },
      ],
    })
  })

  it('filters by every word typed, in names and devices', () => {
    const groups = sensorChoices(config(), hardware, 'gpu hot')
    expect(groups.map((g) => g.entries.map((e) => e.name))).toEqual([['GPU Hot Spot']])
    expect(sensorChoices(config(), hardware, 'tctl')[0].entries[0].name).toBe('CPU temp')
  })
})

describe('matches', () => {
  it('needs every word, in any order, ignoring case', () => {
    expect(matches('', 'x')).toBe(true)
    expect(matches('core gpu', 'GPU Core')).toBe(true)
    expect(matches('core cpu', 'GPU Core')).toBe(false)
  })
})

describe('temperatureUsers', () => {
  it('lists curves and combinations that use it', () => {
    const c = config()
    c.Graph.push({ name: 'CPU curve', input: 'CPU temp', coord: [] })
    c.CustomTemp.push({ name: 'Hottest', kind: 'Max', inputs: ['CPU temp'] })
    expect(temperatureUsers(c, 'CPU temp')).toEqual(['CPU curve', 'Hottest'])
  })
})
