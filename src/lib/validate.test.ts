import { describe, expect, it } from 'vitest'
import { emptyConfig } from './model'
import type { Config, HardwareList } from './types'
import { validate } from './validate'

function good(): Config {
  const config = emptyConfig()
  config.Temp.push({ name: 'CPU', id: 't1' })
  config.Graph.push({ name: 'Curve', input: 'CPU', coord: [{ temp: 40, percent: 30 }, { temp: 80, percent: 100 }] })
  config.Control.push({ name: 'CPU Fan', id: 'c1', input: 'Curve', active: true })
  return config
}

const hardware: HardwareList = {
  Control: [{ name: 'CPU Fan', id: 'c1' }],
  Fan: [],
  Temp: [{ name: 'CPU', id: 't1' }],
}

const messages = (config: Config, hw?: HardwareList) => validate(config, hw).map((i) => `${i.severity}: ${i.message}`)

describe('validate', () => {
  it('has nothing to say about a sound configuration', () => {
    expect(validate(good(), hardware)).toEqual([])
  })

  it('refuses a name two items share', () => {
    const config = good()
    config.Flat.push({ name: 'CPU', value: 50 })
    const issues = validate(config)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ severity: 'error', kind: 'Flat', index: 0 })
  })

  it('warns about links fan-control will ignore', () => {
    const config = good()
    config.Control[0].input = 'Missing'
    config.Graph[0].input = 'CPU Fan'
    expect(messages(config)).toEqual([
      'warning: "CPU Fan" uses "Missing", which does not exist. fan-control will ignore the link.',
      'warning: "Curve" cannot follow "CPU Fan" (a fan). fan-control will ignore the link.',
    ])
  })

  it('warns about hardware this computer does not have', () => {
    const config = good()
    config.Control[0].id = 'other-machine'
    const issues = validate(config, hardware)
    expect(issues).toHaveLength(1)
    expect(issues[0].message).toContain('this computer does not have')
    expect(validate(config, null)).toEqual([])
  })

  it('refuses values fan-control cannot load, and warns about ones it changes', () => {
    const config = good()
    config.Graph[0].coord[0].temp = 300
    expect(validate(config)[0].severity).toBe('error')

    const changed = good()
    changed.Graph[0].coord[1].percent = 120
    changed.Flat.push({ name: 'Loud', value: 150 })
    expect(validate(changed).map((i) => i.severity)).toEqual(['warning', 'warning'])
  })

  it('warns about a two-speed curve that would keep switching', () => {
    const config = good()
    config.Target.push({ name: 'T', input: 'CPU', idleTemp: 70, idleSpeed: 20, loadTemp: 60, loadSpeed: 100 })
    expect(messages(config)).toHaveLength(1)
    expect(messages(config)[0]).toContain('keep switching')
  })

  it('warns about a curve that is not connected to anything', () => {
    const config = good()
    delete config.Graph[0].input
    expect(messages(config)[0]).toContain('follows no temperature')
  })
})

// One rule at a time: the case that must be caught, and the nearest case
// that must not be. `only` gives the issues about one item.
const only = (config: Config, kind: keyof Config, index = 0, hw?: HardwareList) =>
  validate(config, hw)
    .filter((i) => i.kind === kind && i.index === index)
    .map((i) => i.severity)

describe('validate, rule by rule', () => {
  it('refuses an item with a blank name, but not a name with spaces inside', () => {
    const config = good()
    config.Flat.push({ name: '  ', value: 50 }, { name: 'Pump speed', value: 50 })
    expect(only(config, 'Flat', 0)).toEqual(['error'])
    expect(only(config, 'Flat', 1)).toEqual([])
  })

  it('treats names as different when only their case differs, as fan-control does', () => {
    const config = good()
    config.Flat.push({ name: 'cpu', value: 50 })
    expect(validate(config)).toEqual([])
  })

  it('lets a combination take sensors, but not another combination or a curve', () => {
    const config = good()
    config.CustomTemp.push(
      { name: 'Hottest', kind: 'Max', inputs: ['CPU'] },
      { name: 'Nested', kind: 'Max', inputs: ['Hottest'] },
      { name: 'Odd', kind: 'Average', inputs: ['Curve'] },
    )
    expect(only(config, 'CustomTemp', 0)).toEqual([])
    expect(only(config, 'CustomTemp', 1)).toEqual(['warning'])
    expect(only(config, 'CustomTemp', 2)).toEqual(['warning'])
  })

  it('lets a curve follow a combination, and a fan use any kind of curve but not a temperature', () => {
    const config = good()
    config.CustomTemp.push({ name: 'Hottest', kind: 'Max', inputs: ['CPU'] })
    config.Graph[0].input = 'Hottest'
    config.Flat.push({ name: 'Pump', value: 100 })
    config.Control.push({ name: 'Pump Fan', id: 'c2', input: 'Pump', active: true }, { name: 'Odd Fan', id: 'c3', input: 'CPU', active: true })
    expect(only(config, 'Graph')).toEqual([])
    expect(only(config, 'Control', 1)).toEqual([])
    expect(only(config, 'Control', 2)).toEqual(['warning'])
  })

  it('warns about a temperature without a sensor, or with one this computer lacks', () => {
    const config = good()
    config.Temp.push({ name: 'Nothing' }, { name: 'Elsewhere', id: 'linux-only' })
    expect(only(config, 'Temp', 1)).toEqual(['warning'])
    expect(only(config, 'Temp', 2, hardware)).toEqual(['warning'])
    expect(only(config, 'Temp', 2)).toEqual([]) // no hardware list: cannot tell
  })

  it('warns about a speed sensor this computer lacks, but not one with no id', () => {
    const config = good()
    config.Fan.push({ name: 'CPU speed', id: 'f-elsewhere' }, { name: 'Unknown speed' })
    expect(only(config, 'Fan', 0, hardware)).toEqual(['warning'])
    expect(only(config, 'Fan', 1, hardware)).toEqual([])
  })

  it('warns about a combination of nothing', () => {
    const config = good()
    config.CustomTemp.push({ name: 'Empty', kind: 'Max', inputs: [] }, { name: 'One', kind: 'Max', inputs: ['CPU'] })
    expect(only(config, 'CustomTemp', 0)).toEqual(['warning'])
    expect(only(config, 'CustomTemp', 1)).toEqual([])
  })

  it('warns about a curve with no points', () => {
    const config = good()
    config.Graph[0].coord = []
    expect(only(config, 'Graph')).toEqual(['warning'])
  })

  it('accepts curve points up to 255 but refuses fractions and values past it', () => {
    const edge = good()
    edge.Graph[0].coord = [{ temp: 0, percent: 0 }, { temp: 255, percent: 100 }]
    expect(only(edge, 'Graph')).toEqual([])
    for (const point of [{ temp: 256, percent: 50 }, { temp: 40.5, percent: 50 }, { temp: 40, percent: -1 }, { temp: 40, percent: 256 }]) {
      const config = good()
      config.Graph[0].coord = [point]
      expect(only(config, 'Graph'), JSON.stringify(point)).toEqual(['error'])
    }
  })

  it('warns about a point above 100 % and two points at one temperature', () => {
    const config = good()
    config.Graph[0].coord = [{ temp: 40, percent: 101 }]
    expect(only(config, 'Graph')).toEqual(['warning'])
    config.Graph[0].coord = [{ temp: 40, percent: 100 }, { temp: 40, percent: 50 }]
    expect(validate(config).map((i) => i.message)).toEqual(['"Curve" has two points at 40 °C; fan-control keeps one.'])
  })

  it('checks a linear curve the way fan-control resets one', () => {
    const linear = (minTemp: number, minSpeed: number, maxTemp: number, maxSpeed: number) => {
      const config = good()
      config.Linear.push({ name: 'L', input: 'CPU', minTemp, minSpeed, maxTemp, maxSpeed })
      return only(config, 'Linear')
    }
    expect(linear(40, 20, 80, 100)).toEqual([])
    expect(linear(60, 20, 60, 90)).toEqual([]) // a step: fan-control keeps it
    expect(linear(40, 50, 80, 50)).toEqual([]) // flat: kept too
    expect(linear(80, 20, 40, 100)).toEqual(['warning'])
    expect(linear(40, 100, 80, 20)).toEqual(['warning'])
    expect(linear(40, 20, 80, 101)).toEqual(['warning'])
    expect(linear(40, 20, 256, 100)).toEqual(['error'])
  })

  it('checks a two-speed curve: switching back at or above where it leaves idle', () => {
    const target = (idleTemp: number, loadTemp: number, loadSpeed = 100) => {
      const config = good()
      config.Target.push({ name: 'T', input: 'CPU', idleTemp, idleSpeed: 20, loadTemp, loadSpeed })
      return only(config, 'Target')
    }
    expect(target(59, 60)).toEqual([])
    expect(target(60, 60)).toEqual(['warning'])
    expect(target(40, 70, 101)).toEqual(['warning'])
    expect(target(40, 70, 256)).toEqual(['error'])
  })

  it("checks a fixed speed against fan-control's 16-bit limit, and its use of 50 % above 100", () => {
    const flat = (value: number) => {
      const config = good()
      config.Flat.push({ name: 'F', value })
      return only(config, 'Flat')
    }
    expect(flat(100)).toEqual([])
    expect(flat(101)).toEqual(['warning'])
    expect(flat(65535)).toEqual(['warning'])
    expect(flat(65536)).toEqual(['error'])
    expect(flat(-1)).toEqual(['error'])
    expect(flat(50.5)).toEqual(['error'])
  })

  it('does not report a fan that uses nothing', () => {
    const config = good()
    delete config.Control[0].input
    config.Control[0].active = false
    expect(validate(config, hardware)).toEqual([])
  })
})
