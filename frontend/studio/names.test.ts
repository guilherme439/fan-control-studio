import { describe, expect, it } from 'vitest'
import type { CombinedTemperature, LineCurve, StudioConfig } from './config'
import { remove, rename, uniqueName, usersOf } from './names'

/** Two fans, each using a curve; one curve follows a sensor, the other the hottest of two. */
function sample(): StudioConfig {
  return {
    fans: [
      { name: 'CPU Fan', output: '/lpc/nct6687d/0/control/0', curve: 'CPU curve', driven: true },
      { name: 'System Fan #1', output: '/lpc/nct6687d/0/control/2', curve: 'Case curve', driven: true },
    ],
    curves: [
      { shape: 'points', name: 'Case curve', temperature: 'Hottest', points: [{ temp: 40, speed: 30 }] },
      { shape: 'line', name: 'CPU curve', temperature: 'CPU', start: { temp: 40, speed: 20 }, end: { temp: 80, speed: 100 } },
    ],
    temperatures: [
      { type: 'sensor', name: 'CPU', sensor: '/amdcpu/0/temperature/2' },
      { type: 'sensor', name: 'GPU', sensor: '/gpu-amd/5/temperature/0' },
      { type: 'combined', name: 'Hottest', combine: 'hottest', of: ['CPU', 'GPU'] },
    ],
    speedSensors: [],
  }
}

const hottest = (config: StudioConfig) => config.temperatures[2] as CombinedTemperature
const cpuCurve = (config: StudioConfig) => config.curves[1] as LineCurve

describe('uniqueName', () => {
  it('finds a free name across every kind of item', () => {
    const config = sample()

    expect(uniqueName(config, 'New')).toBe('New')
    expect(uniqueName(config, 'CPU')).toBe('CPU 2')
    config.curves.push({ shape: 'fixed', name: 'CPU 2', speed: 50 })
    expect(uniqueName(config, 'CPU')).toBe('CPU 3')
  })

  it('names an item with a blank name "Unnamed", never an empty name', () => {
    const config = sample()

    expect(uniqueName(config, '   ')).toBe('Unnamed')
    config.curves.push({ shape: 'fixed', name: 'Unnamed', speed: 50 })
    expect(uniqueName(config, '')).toBe('Unnamed 2')
  })
})

describe('rename', () => {
  it('renames every link to the item', () => {
    const config = sample()

    rename(config, { list: 'temperatures', index: 0 }, 'Processor')

    expect(hottest(config).of).toEqual(['Processor', 'GPU'])
    expect(cpuCurve(config).temperature).toBe('Processor')
  })

  it('renames a curve in the fans that use it', () => {
    const config = sample()

    rename(config, { list: 'curves', index: 0 }, 'Quiet')

    expect(config.fans[1].curve).toBe('Quiet')
  })

  it('renames every mention in a combination that lists a temperature twice', () => {
    const config = sample()
    hottest(config).of = ['CPU', 'GPU', 'CPU']

    rename(config, { list: 'temperatures', index: 0 }, 'Processor')

    expect(hottest(config).of).toEqual(['Processor', 'GPU', 'Processor'])
  })

  it('leaves links alone when renaming the one of two same-named items they do not reach', () => {
    const config = sample()
    // fan-control resolves "CPU" to the sensor temperature, not this fixed speed.
    config.curves.push({ shape: 'fixed', name: 'CPU', speed: 50 })

    rename(config, { list: 'curves', index: 2 }, 'Pump')

    expect(cpuCurve(config).temperature).toBe('CPU')
    expect(hottest(config).of).toEqual(['CPU', 'GPU'])
  })

  it('takes the links along when renaming the one of two same-named items they reach', () => {
    const config = sample()
    config.curves.push({ shape: 'fixed', name: 'CPU', speed: 50 })

    rename(config, { list: 'temperatures', index: 0 }, 'Processor')

    expect(cpuCurve(config).temperature).toBe('Processor')
    expect(config.curves[2].name).toBe('CPU')
  })
})

describe('remove', () => {
  it('removes the links to it', () => {
    const config = sample()

    remove(config, { list: 'temperatures', index: 1 })
    expect((config.temperatures[1] as CombinedTemperature).of).toEqual(['CPU'])

    remove(config, { list: 'curves', index: 1 })
    expect(config.fans[0]).not.toHaveProperty('curve')
  })

  it('unlinks every fan using a removed curve, and every mention in a combination', () => {
    const config = sample()
    config.fans[0].curve = 'Case curve'
    hottest(config).of = ['GPU', 'CPU', 'GPU']

    remove(config, { list: 'curves', index: 0 })
    remove(config, { list: 'temperatures', index: 1 })

    expect(config.fans.every((fan) => !('curve' in fan))).toBe(true)
    expect((config.temperatures[1] as CombinedTemperature).of).toEqual(['CPU'])
  })

  it('keeps links that another item of the same name still answers to', () => {
    const config = sample()
    config.curves.push({ shape: 'fixed', name: 'Case curve', speed: 50 })

    remove(config, { list: 'curves', index: 0 })

    expect(config.fans[1].curve).toBe('Case curve')
  })
})

describe('usersOf', () => {
  it('lists what follows an item', () => {
    expect(usersOf(sample(), 'CPU')).toEqual([
      { list: 'curves', index: 1 },
      { list: 'temperatures', index: 2 },
    ])
  })
})
