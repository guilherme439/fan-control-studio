import { describe, expect, it } from 'vitest'
import {
  addBehavior,
  addControl,
  configFromHardware,
  convertLinearToGraph,
  duplicateBehavior,
  emptyConfig,
  findByName,
  removeNode,
  renameNode,
  tempForSensor,
  uniqueName,
  usersOf,
} from './model'
import { graphSpeed, linearSpeed } from './evaluate'
import type { Config, HardwareList } from './types'

function sample(): Config {
  const config = emptyConfig()
  config.Temp.push({ name: 'CPU', id: '/amdcpu/0/temperature/2' }, { name: 'GPU', id: '/gpu-amd/5/temperature/0' })
  config.CustomTemp.push({ name: 'Hottest', kind: 'Max', inputs: ['CPU', 'GPU'] })
  config.Graph.push({ name: 'Case curve', input: 'Hottest', coord: [{ temp: 40, percent: 30 }] })
  config.Linear.push({ name: 'CPU curve', input: 'CPU', minTemp: 40, minSpeed: 20, maxTemp: 80, maxSpeed: 100 })
  config.Control.push(
    { name: 'CPU Fan', id: '/lpc/nct6687d/0/control/0', input: 'CPU curve', active: true },
    { name: 'System Fan #1', id: '/lpc/nct6687d/0/control/2', input: 'Case curve', active: true },
  )
  return config
}

describe('names', () => {
  it('finds a free name across every kind', () => {
    const config = sample()
    expect(uniqueName(config, 'New')).toBe('New')
    expect(uniqueName(config, 'CPU')).toBe('CPU 2')
    config.Flat.push({ name: 'CPU 2', value: 50 })
    expect(uniqueName(config, 'CPU')).toBe('CPU 3')
  })

  it('resolves a shared name the way fan-control does: temperatures before fans outputs', () => {
    const config = sample()
    config.Control.push({ name: 'CPU', active: false })
    expect(findByName(config, 'CPU')).toEqual({ kind: 'Temp', index: 0 })
  })
})

describe('renameNode', () => {
  it('renames every link to the item', () => {
    const config = sample()
    renameNode(config, { kind: 'Temp', index: 0 }, 'Processor')
    expect(config.CustomTemp[0].inputs).toEqual(['Processor', 'GPU'])
    expect(config.Linear[0].input).toBe('Processor')
  })

  it('renames a behavior in the fans that follow it', () => {
    const config = sample()
    renameNode(config, { kind: 'Graph', index: 0 }, 'Quiet')
    expect(config.Control[1].input).toBe('Quiet')
  })
})

describe('removeNode', () => {
  it('removes the links to it', () => {
    const config = sample()
    removeNode(config, { kind: 'Temp', index: 1 })
    expect(config.CustomTemp[0].inputs).toEqual(['CPU'])
    removeNode(config, { kind: 'Linear', index: 0 })
    expect(config.Control[0].input).toBeUndefined()
  })

  it('keeps links that another item of the same name still answers', () => {
    const config = sample()
    config.Flat.push({ name: 'Case curve', value: 50 })
    removeNode(config, { kind: 'Graph', index: 0 })
    expect(config.Control[1].input).toBe('Case curve')
  })
})

describe('usersOf', () => {
  it('lists what follows an item', () => {
    expect(usersOf(sample(), 'CPU')).toEqual([
      { kind: 'CustomTemp', index: 0 },
      { kind: 'Linear', index: 0 },
    ])
  })
})

describe('behaviors', () => {
  it('adds one with a free name', () => {
    const config = sample()
    const ref = addBehavior(config, 'Graph')
    expect(config.Graph[ref.index].name).toBe('New curve')
    expect(config.Graph[ref.index].coord.length).toBeGreaterThan(1)
  })

  it('duplicates one right after the original', () => {
    const config = sample()
    const ref = duplicateBehavior(config, { kind: 'Graph', index: 0 })
    expect(ref).toEqual({ kind: 'Graph', index: 1 })
    expect(config.Graph[1].name).toBe('Case curve copy')
    config.Graph[1].coord[0].percent = 99
    expect(config.Graph[0].coord[0].percent).toBe(30)
  })

  it('turns a Linear into the Graph that behaves the same', () => {
    const config = sample()
    const linear = { ...config.Linear[0] }
    const ref = convertLinearToGraph(config, 0)
    const graph = config.Graph[ref.index]
    expect(config.Linear).toHaveLength(0)
    expect(graph.name).toBe('CPU curve')
    expect(config.Control[0].input).toBe('CPU curve')
    for (let t = 0; t <= 110; t++) expect(graphSpeed(graph, t)).toBe(linearSpeed(linear, t))
  })
})

describe('hardware', () => {
  const hardware: HardwareList = {
    Control: [
      { name: 'CPU Fan', id: '/lpc/nct6687d/0/control/0' },
      { name: 'GPU Fan', id: '/gpu-amd/5/control/0' },
    ],
    Fan: [{ name: 'CPU Fan', id: '/lpc/nct6687d/0/fan/0' }],
    Temp: [
      { name: 'Temperature', id: '/ssd/1/temperature/0' },
      { name: 'Temperature', id: '/ssd/0/temperature/0' },
    ],
  }

  it('reuses the Temp a sensor already has', () => {
    const config = sample()
    expect(tempForSensor(config, { name: 'Core (Tctl/Tdie)', id: '/amdcpu/0/temperature/2' })).toBe('CPU')
    expect(config.Temp).toHaveLength(2)
  })

  it('gives sensors that share a name different Temps', () => {
    const config = emptyConfig()
    expect(tempForSensor(config, hardware.Temp[0])).toBe('Temperature')
    expect(tempForSensor(config, hardware.Temp[1])).toBe('Temperature 2')
  })

  it('starts a configuration with every fan output, left alone', () => {
    const config = configFromHardware(hardware)
    expect(config.Control.map((c) => [c.name, c.active, c.input])).toEqual([
      ['CPU Fan', false, undefined],
      ['GPU Fan', false, undefined],
    ])
    expect(config.Fan[0].name).toBe('CPU Fan speed')
    expect(configFromHardware(null)).toEqual(emptyConfig())
  })

  it('adds a fan output, switched on', () => {
    const config = sample()
    const ref = addControl(config, hardware.Control[1])
    expect(config.Control[ref.index]).toEqual({ name: 'GPU Fan', id: '/gpu-amd/5/control/0', active: true })
  })
})
