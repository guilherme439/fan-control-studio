import { describe, expect, it } from 'vitest'
import {
  addBehavior,
  addControl,
  completeConfig,
  configFromHardware,
  convertLinearToGraph,
  duplicateBehavior,
  emptyConfig,
  findByName,
  moveControl,
  removeNode,
  renameNode,
  tempForSensor,
  uniqueName,
  usersOf,
} from './model'
import { graphSpeed, linearSpeed } from './evaluate'
import type { Config, HardwareList, Linear } from './types'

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

  it('names an item with a blank name "Unnamed", never an empty name', () => {
    const config = sample()
    expect(uniqueName(config, '   ')).toBe('Unnamed')
    config.Flat.push({ name: 'Unnamed', value: 50 })
    expect(uniqueName(config, '')).toBe('Unnamed 2')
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

  it('renames every mention in a combination that lists a sensor twice', () => {
    const config = sample()
    config.CustomTemp[0].inputs = ['CPU', 'GPU', 'CPU']
    renameNode(config, { kind: 'Temp', index: 0 }, 'Processor')
    expect(config.CustomTemp[0].inputs).toEqual(['Processor', 'GPU', 'Processor'])
  })

  it('leaves links alone when renaming the one of two same-named items they do not reach', () => {
    const config = sample()
    // fan-control resolves "CPU" to the Temp, so the Linear and the
    // combination follow the Temp, not this Flat.
    config.Flat.push({ name: 'CPU', value: 50 })
    renameNode(config, { kind: 'Flat', index: 0 }, 'Pump')
    expect(config.Linear[0].input).toBe('CPU')
    expect(config.CustomTemp[0].inputs).toEqual(['CPU', 'GPU'])

    // Renaming the one they do reach takes them along.
    config.Flat[0].name = 'CPU'
    renameNode(config, { kind: 'Temp', index: 0 }, 'Processor')
    expect(config.Linear[0].input).toBe('Processor')
    expect(config.Flat[0].name).toBe('CPU')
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

  it('unlinks every fan using a removed behavior, and every mention in a combination', () => {
    const config = sample()
    config.Control[0].input = 'Case curve'
    config.CustomTemp[0].inputs = ['GPU', 'CPU', 'GPU']
    removeNode(config, { kind: 'Graph', index: 0 })
    expect(config.Control.map((c) => c.input)).toEqual([undefined, undefined])
    expect(config.Control.every((c) => !('input' in c))).toBe(true)
    removeNode(config, { kind: 'Temp', index: 1 })
    expect(config.CustomTemp[0].inputs).toEqual(['CPU'])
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

  it('names a copy of a copy, and a second copy, without clashing', () => {
    const config = sample()
    duplicateBehavior(config, { kind: 'Graph', index: 0 })
    duplicateBehavior(config, { kind: 'Graph', index: 0 })
    duplicateBehavior(config, { kind: 'Graph', index: 1 })
    expect(config.Graph.map((g) => g.name)).toEqual(['Case curve', 'Case curve copy 2', 'Case curve copy 2 copy', 'Case curve copy'])
  })

  it('turns any Linear fan-control runs as written into a Graph with the same speed at every temperature', () => {
    // Every shape fan-control keeps on load: rising, flat, and a step (both
    // temperatures equal), including at the ends of the range.
    const shapes: Omit<Linear, 'name'>[] = [
      { minTemp: 40, minSpeed: 20, maxTemp: 80, maxSpeed: 100 },
      { minTemp: 0, minSpeed: 0, maxTemp: 100, maxSpeed: 100 },
      { minTemp: 30, minSpeed: 50, maxTemp: 31, maxSpeed: 51 },
      { minTemp: 50, minSpeed: 60, maxTemp: 90, maxSpeed: 60 },
      { minTemp: 60, minSpeed: 20, maxTemp: 60, maxSpeed: 90 },
      { minTemp: 100, minSpeed: 10, maxTemp: 100, maxSpeed: 100 },
      { minTemp: 0, minSpeed: 30, maxTemp: 0, maxSpeed: 70 },
      { minTemp: 255, minSpeed: 40, maxTemp: 255, maxSpeed: 100 },
    ]
    for (const shape of shapes) {
      const config = emptyConfig()
      const linear: Linear = { name: 'L', input: 'CPU', ...shape }
      config.Linear.push({ ...linear })
      const graph = config.Graph[convertLinearToGraph(config, 0).index]
      expect(graph.input).toBe('CPU')
      // Points fan-control keeps as given: no two at one temperature.
      expect(new Set(graph.coord.map((c) => c.temp)).size).toBe(graph.coord.length)
      for (let t = 0; t <= 255; t++) {
        expect(graphSpeed(graph, t), `${JSON.stringify(shape)} at ${t} °C`).toBe(linearSpeed(linear, t))
      }
    }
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

  it('gives fan outputs and speed sensors that share a name different names', () => {
    const config = configFromHardware({
      Control: [
        { name: 'Fan #1', id: '/lpc/a/0/control/0' },
        { name: 'Fan #1', id: '/lpc/b/0/control/0' },
      ],
      Fan: [
        { name: 'Fan #1', id: '/lpc/a/0/fan/0' },
        { name: 'Fan #1', id: '/lpc/b/0/fan/0' },
      ],
      Temp: [],
    })
    const names = [...config.Control, ...config.Fan].map((i) => i.name)
    expect(names).toEqual(['Fan #1', 'Fan #1 2', 'Fan #1 speed', 'Fan #1 speed 2'])
  })

  it('fills in the lists a file leaves out, keeping the ones it has', () => {
    const control = { name: 'CPU Fan', active: true }
    const config = completeConfig({ Control: [control] })
    expect(config.Control).toEqual([control])
    expect(Object.keys(config).sort()).toEqual(Object.keys(emptyConfig()).sort())
    expect(config.Graph).toEqual([])
  })

  it('adds a fan output, switched on', () => {
    const config = sample()
    const ref = addControl(config, hardware.Control[1])
    expect(config.Control[ref.index]).toEqual({ name: 'GPU Fan', id: '/gpu-amd/5/control/0', active: true })
  })

  it('moves a fan to another place in the list, down or up', () => {
    const config = sample()
    config.Control.push({ name: 'Rear Fan', id: '/lpc/nct6687d/0/control/1', active: true })

    moveControl(config, 0, 2)
    expect(config.Control.map((c) => c.name)).toEqual(['System Fan #1', 'Rear Fan', 'CPU Fan'])
    moveControl(config, 2, 0)
    expect(config.Control.map((c) => c.name)).toEqual(['CPU Fan', 'System Fan #1', 'Rear Fan'])
  })
})
