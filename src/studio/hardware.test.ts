import { describe, expect, it } from 'vitest'
import { toHardware, toPart } from '../fan-control/hardware'
import { emptyConfig } from './config'
import { configFromHardware, groupByDevice } from './hardware'

const hardware = toHardware({
  Control: [
    { name: 'CPU Fan', id: '/lpc/nct6687d/0/control/0' },
    { name: 'GPU Fan', id: '/gpu-amd/5/control/0' },
  ],
  Fan: [{ name: 'CPU Fan', id: '/lpc/nct6687d/0/fan/0' }],
  Temp: [],
})

describe('groupByDevice', () => {
  it('puts the motherboard first, then the CPU, then GPUs, then the rest', () => {
    const groups = groupByDevice(
      [
        { name: 'Temperature', id: '/ssd/0/temperature/0' },
        { name: 'GPU Core', id: '/gpu-amd/5/temperature/0' },
        { name: 'Core (Tctl/Tdie)', id: '/amdcpu/0/temperature/2' },
        { name: 'CPU', id: '/lpc/nct6687d/0/temperature/0' },
        { name: 'System', id: '/lpc/nct6687d/0/temperature/1' },
      ].map(toPart),
    )

    expect(groups.map((group) => [group.label, group.parts.length])).toEqual([
      ['Motherboard (nct6687d)', 2],
      ['CPU', 1],
      ['AMD GPU', 1],
      ['Storage 1', 1],
    ])
  })
})

describe('configFromHardware', () => {
  it('starts a configuration with every fan output, left to the motherboard, and every speed sensor', () => {
    const config = configFromHardware(hardware)

    expect(config.fans).toEqual([
      { name: 'CPU Fan', output: '/lpc/nct6687d/0/control/0', driven: false },
      { name: 'GPU Fan', output: '/gpu-amd/5/control/0', driven: false },
    ])
    expect(config.speedSensors).toEqual([{ name: 'CPU Fan speed', sensor: '/lpc/nct6687d/0/fan/0' }])
    expect(configFromHardware(null)).toEqual(emptyConfig())
  })

  it('gives fan outputs and speed sensors that share a name different names', () => {
    const shared = toHardware({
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

    const config = configFromHardware(shared)

    expect([...config.fans, ...config.speedSensors].map((item) => item.name)).toEqual(['Fan #1', 'Fan #1 2', 'Fan #1 speed', 'Fan #1 speed 2'])
  })
})
