import { describe, expect, it } from 'vitest'
import { toHardware } from '../fan-control/hardware'
import { emptyConfig } from './config'
import { addFan, moveFan } from './fans'

const outputs = toHardware({
  Control: [{ name: 'GPU Fan', id: '/gpu-amd/5/control/0' }],
  Fan: [],
  Temp: [],
}).outputs

describe('fans', () => {
  it('adds a fan for an output, driven by fan-control', () => {
    const config = emptyConfig()

    const ref = addFan(config, outputs[0])

    expect(config.fans[ref.index]).toEqual({ name: 'GPU Fan', output: '/gpu-amd/5/control/0', driven: true })
  })

  it('moves a fan to another place in the list, down or up', () => {
    const config = emptyConfig()
    config.fans.push({ name: 'CPU Fan', driven: true }, { name: 'System Fan #1', driven: true }, { name: 'Rear Fan', driven: true })
    const names = () => config.fans.map((fan) => fan.name)

    moveFan(config, 0, 2)
    expect(names()).toEqual(['System Fan #1', 'Rear Fan', 'CPU Fan'])

    moveFan(config, 2, 0)
    expect(names()).toEqual(['CPU Fan', 'System Fan #1', 'Rear Fan'])
  })
})
