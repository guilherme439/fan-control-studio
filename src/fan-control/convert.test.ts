import { describe, expect, it } from 'vitest'
import type { StudioConfig } from '../studio/config'
import { toFanControl, toStudio } from './convert'
import type { Config } from './schema'

/** Every kind of item, as in fan-control's own example configurations. */
function everyKind(): Config {
  return {
    Control: [
      { name: 'CPU', id: '/lpc/nct6798d/control/1', input: 'linear1', active: true },
      { name: 'Case', input: 'curve', active: false },
    ],
    Fan: [{ name: 'fan1', id: 'fan1-nct6798-isa-0290-fan1_input' }],
    Temp: [
      { name: 'Core (Tctl/Tdie)', id: '/amdcpu/0/temperature/2' },
      { name: 'GPU', id: '/gpu-nvidia/0/temperature/0' },
    ],
    CustomTemp: [{ name: 'hottest', kind: 'Max', inputs: ['Core (Tctl/Tdie)', 'GPU'] }],
    Graph: [{ name: 'curve', input: 'hottest', coord: [{ temp: 30, percent: 20 }, { temp: 80, percent: 100 }] }],
    Flat: [{ name: 'flat1', value: 70 }],
    Linear: [{ name: 'linear1', input: 'Core (Tctl/Tdie)', minTemp: 10, minSpeed: 10, maxTemp: 70, maxSpeed: 100 }],
    Target: [{ name: 'target1', input: 'GPU', idleTemp: 40, idleSpeed: 10, loadTemp: 70, loadSpeed: 100 }],
  }
}

describe('toStudio', () => {
  it('reads every kind of item in the studio’s terms', () => {
    const expected: StudioConfig = {
      fans: [
        { name: 'CPU', output: '/lpc/nct6798d/control/1', curve: 'linear1', driven: true },
        { name: 'Case', curve: 'curve', driven: false },
      ],
      curves: [
        { shape: 'points', name: 'curve', temperature: 'hottest', points: [{ temp: 30, speed: 20 }, { temp: 80, speed: 100 }] },
        { shape: 'line', name: 'linear1', temperature: 'Core (Tctl/Tdie)', start: { temp: 10, speed: 10 }, end: { temp: 70, speed: 100 } },
        { shape: 'twoSpeed', name: 'target1', temperature: 'GPU', idle: { temp: 40, speed: 10 }, load: { temp: 70, speed: 100 } },
        { shape: 'fixed', name: 'flat1', speed: 70 },
      ],
      temperatures: [
        { type: 'sensor', name: 'Core (Tctl/Tdie)', sensor: '/amdcpu/0/temperature/2' },
        { type: 'sensor', name: 'GPU', sensor: '/gpu-nvidia/0/temperature/0' },
        { type: 'combined', name: 'hottest', combine: 'hottest', of: ['Core (Tctl/Tdie)', 'GPU'] },
      ],
      speedSensors: [{ name: 'fan1', sensor: 'fan1-nct6798-isa-0290-fan1_input' }],
    }

    expect(toStudio(everyKind())).toStrictEqual(expected)
  })

  it('reads a file that leaves lists out as having none', () => {
    const expected: StudioConfig = { fans: [{ name: 'CPU', driven: false }], curves: [], temperatures: [], speedSensors: [] }

    expect(toStudio({ Control: [{ name: 'CPU', active: false }] })).toStrictEqual(expected)
  })

  it('names each way of combining', () => {
    const combined = (kind: 'Max' | 'Average' | 'Min') => toStudio({ CustomTemp: [{ name: 'c', kind, inputs: [] }] }).temperatures[0]

    expect(combined('Max')).toMatchObject({ combine: 'hottest' })
    expect(combined('Average')).toMatchObject({ combine: 'average' })
    expect(combined('Min')).toMatchObject({ combine: 'coolest' })
  })
})

describe('toFanControl', () => {
  it('writes back what it read', () => {
    expect(toFanControl(toStudio(everyKind()))).toStrictEqual(everyKind())
  })

  it('keeps keys the studio does not know, on items and on the file', () => {
    const withUnknownKeys = {
      ...everyKind(),
      future_top_level: 'kept',
      Control: [{ name: 'CPU', active: true, min_rpm: 300 }],
      Graph: [{ name: 'curve', coord: [], smoothing: 3 }],
    } as unknown as Config

    const studioConfig = toStudio(withUnknownKeys)

    expect(studioConfig.unknownKeys).toStrictEqual({ future_top_level: 'kept' })
    expect(studioConfig.fans[0].unknownKeys).toStrictEqual({ min_rpm: 300 })
    expect(toFanControl(studioConfig)).toStrictEqual(withUnknownKeys)
  })

  it('writes curves of each shape to their own list, in the order they come', () => {
    const studioConfig: StudioConfig = {
      fans: [],
      curves: [
        { shape: 'fixed', name: 'b', speed: 50 },
        { shape: 'points', name: 'a', points: [] },
        { shape: 'fixed', name: 'c', speed: 60 },
      ],
      temperatures: [],
      speedSensors: [],
    }

    const written = toFanControl(studioConfig)

    expect(written.Flat.map((flat) => flat.name)).toEqual(['b', 'c'])
    expect(written.Graph.map((graph) => graph.name)).toEqual(['a'])
  })
})
