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
      'warning: "CPU Fan" follows "Missing", which does not exist. fan-control will ignore the link.',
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
