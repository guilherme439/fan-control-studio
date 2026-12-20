import { describe, expect, it } from 'vitest'
import { toHardware } from '../fan-control/hardware'
import { emptyConfig, type StudioConfig } from './config'
import {
  createCombined,
  describeTemperature,
  matches,
  sensorChoices,
  suggestCombinedName,
  temperatureUsers,
  useChoice,
} from './temperatures'

const hardware = toHardware({
  Control: [],
  Fan: [],
  Temp: [
    { name: 'Core (Tctl/Tdie)', id: '/amdcpu/0/temperature/2' },
    { name: 'GPU Core', id: '/gpu-amd/5/temperature/0' },
    { name: 'GPU Hot Spot', id: '/gpu-amd/5/temperature/7' },
    { name: 'Thermal Sensor High Limit', id: '/memory/dimm/1/temperature/3' },
  ],
})
const [cpuSensor, gpuCoreSensor] = hardware.temperatureSensors

function withCpu(): StudioConfig {
  const config = emptyConfig()
  config.temperatures.push({ type: 'sensor', name: 'CPU temp', sensor: cpuSensor.id })
  return config
}

const names = (config: StudioConfig) => config.temperatures.map((temperature) => temperature.name)

describe('describeTemperature', () => {
  it('describes a sensor, a combination and a missing one', () => {
    const config = withCpu()
    config.temperatures.push({ type: 'combined', name: 'Hottest', combine: 'hottest', of: ['CPU temp', 'GPU'] })

    expect(describeTemperature(config, hardware, 'CPU temp')).toMatchObject({ type: 'sensor', detail: 'Core (Tctl/Tdie) · CPU', problem: false })
    expect(describeTemperature(config, hardware, 'Hottest')).toMatchObject({ type: 'combined', detail: 'Hottest of CPU temp, GPU' })
    expect(describeTemperature(config, hardware, 'Nope')).toMatchObject({ type: 'missing', problem: true })
  })

  it("does not repeat a sensor's own name, or what a suggested name already says", () => {
    const config = emptyConfig()
    config.temperatures.push(
      { type: 'sensor', name: 'GPU Core', sensor: gpuCoreSensor.id },
      { type: 'sensor', name: 'Unlinked' },
      { type: 'combined', name: 'Hottest of GPU Core and Unlinked', combine: 'hottest', of: ['GPU Core', 'Unlinked'] },
      { type: 'combined', name: 'Empty', combine: 'average', of: [] },
    )

    expect(describeTemperature(config, hardware, 'GPU Core').detail).toBe('AMD GPU')
    expect(describeTemperature(config, hardware, 'Unlinked')).toMatchObject({ detail: 'No sensor chosen', problem: true })
    expect(describeTemperature(config, hardware, 'Hottest of GPU Core and Unlinked').detail).toBe('Hottest of 2 sensors')
    expect(describeTemperature(config, hardware, 'Empty')).toMatchObject({ type: 'combined', detail: 'No sensors chosen yet', problem: true })
  })

  it('says when a sensor is not on this computer, but only when it knows', () => {
    const config = emptyConfig()
    config.temperatures.push({ type: 'sensor', name: 'Linux CPU', sensor: 'Tctl-k10temp-pci-00c3-temp1_input' })

    expect(describeTemperature(config, hardware, 'Linux CPU')).toMatchObject({ detail: 'Sensor not on this computer', problem: true })
    expect(describeTemperature(config, null, 'Linux CPU')).toMatchObject({ detail: 'Tctl-k10temp-pci-00c3-temp1_input', problem: false })
  })
})

describe('suggestCombinedName', () => {
  it('names what it combines', () => {
    expect(suggestCombinedName('hottest', [])).toBe('Hottest')
    expect(suggestCombinedName('hottest', ['CPU temp', 'GPU Core'])).toBe('Hottest of CPU temp and GPU Core')
    expect(suggestCombinedName('average', ['a', 'b', 'c'])).toBe('Average of 3 sensors')
  })
})

describe('useChoice', () => {
  it('adds a sensor to the configuration once, however often it is chosen', () => {
    const config = withCpu()

    expect(useChoice(config, { sensor: gpuCoreSensor })).toBe('GPU Core')
    expect(useChoice(config, { sensor: gpuCoreSensor })).toBe('GPU Core')
    expect(useChoice(config, { temperature: 'CPU temp' })).toBe('CPU temp')
    expect(names(config)).toEqual(['CPU temp', 'GPU Core'])
  })

  it('gives sensors that share a name different temperatures', () => {
    const ssds = toHardware({
      Control: [],
      Fan: [],
      Temp: [
        { name: 'Temperature', id: '/ssd/1/temperature/0' },
        { name: 'Temperature', id: '/ssd/0/temperature/0' },
      ],
    })
    const config = emptyConfig()

    expect(useChoice(config, { sensor: ssds.temperatureSensors[0] })).toBe('Temperature')
    expect(useChoice(config, { sensor: ssds.temperatureSensors[1] })).toBe('Temperature 2')
  })
})

describe('createCombined', () => {
  it('adds the sensors it needs, and a free name', () => {
    const config = withCpu()
    const expectedName = 'Hottest of CPU temp and GPU Core'

    const name = createCombined(config, 'hottest', [{ temperature: 'CPU temp' }, { sensor: gpuCoreSensor }], '')

    expect(name).toBe(expectedName)
    expect(config.temperatures).toEqual([
      { type: 'sensor', name: 'CPU temp', sensor: cpuSensor.id },
      { type: 'sensor', name: 'GPU Core', sensor: gpuCoreSensor.id },
      { type: 'combined', name: expectedName, combine: 'hottest', of: ['CPU temp', 'GPU Core'] },
    ])
    expect(createCombined(config, 'hottest', [{ temperature: 'CPU temp' }, { temperature: 'GPU Core' }], '')).toBe(`${expectedName} 2`)
  })

  it('keeps a name given by hand, trimmed, made free if something has it', () => {
    const config = withCpu()

    expect(createCombined(config, 'average', [{ temperature: 'CPU temp' }], '  CPU temp  ')).toBe('CPU temp 2')
    expect(createCombined(config, 'coolest', [{ temperature: 'CPU temp' }], '   ')).toBe('Coolest of CPU temp')
  })
})

describe('sensorChoices', () => {
  it("lists each sensor once by device, under its temperature's name if it has one, without constant readings", () => {
    const groups = sensorChoices(withCpu(), hardware)

    expect(groups.map((group) => [group.label, group.entries.map((entry) => entry.name)])).toEqual([
      ['CPU', ['CPU temp']],
      ['AMD GPU', ['GPU Core', 'GPU Hot Spot']],
    ])
    expect(groups[0].entries[0]).toEqual({ choice: { temperature: 'CPU temp' }, name: 'CPU temp', sensorName: 'Core (Tctl/Tdie)' })
    expect(groups[1].entries[0].choice).toEqual({ sensor: gpuCoreSensor })
  })

  it('keeps a constant reading the configuration uses only when asked to', () => {
    const config = withCpu()
    config.temperatures.push({ type: 'sensor', name: 'DIMM limit', sensor: '/memory/dimm/1/temperature/3' })
    const keepLimit = (name: string) => name === 'DIMM limit'

    expect(sensorChoices(config, hardware).some((group) => group.label.startsWith('Memory'))).toBe(false)
    expect(sensorChoices(config, hardware, '', keepLimit).at(-1)?.entries.map((entry) => entry.name)).toEqual(['DIMM limit'])
  })

  it('puts temperatures whose sensor is not listed first', () => {
    const config = withCpu()
    config.temperatures.push({ type: 'sensor', name: 'Linux CPU', sensor: 'Tctl-k10temp-pci-00c3-temp1_input' })
    const expected = { label: 'Not on this computer', entries: [{ choice: { temperature: 'Linux CPU' }, name: 'Linux CPU' }] }

    expect(sensorChoices(config, hardware)[0]).toEqual(expected)
    expect(sensorChoices(config, null).map((group) => [group.label, group.entries.length])).toEqual([['In this configuration', 2]])
  })

  it('lists every temperature that reads the same sensor', () => {
    const config = withCpu()
    config.temperatures.push({ type: 'sensor', name: 'CPU again', sensor: cpuSensor.id })

    expect(sensorChoices(config, hardware)[0]).toEqual({
      label: 'CPU',
      entries: [
        { choice: { temperature: 'CPU temp' }, name: 'CPU temp', sensorName: 'Core (Tctl/Tdie)' },
        { choice: { temperature: 'CPU again' }, name: 'CPU again', sensorName: 'Core (Tctl/Tdie)' },
      ],
    })
  })

  it('filters by every word typed, in names and devices', () => {
    const groups = sensorChoices(withCpu(), hardware, 'gpu hot')

    expect(groups.map((group) => group.entries.map((entry) => entry.name))).toEqual([['GPU Hot Spot']])
    expect(sensorChoices(withCpu(), hardware, 'tctl')[0].entries[0].name).toBe('CPU temp')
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
    const config = withCpu()
    config.curves.push({ shape: 'points', name: 'CPU curve', temperature: 'CPU temp', points: [] })
    config.temperatures.push({ type: 'combined', name: 'Hottest', combine: 'hottest', of: ['CPU temp'] })

    expect(temperatureUsers(config, 'CPU temp')).toEqual(['CPU curve', 'Hottest'])
  })
})
