import { describe, expect, it } from 'vitest'
import type { StudioConfig } from '../studio/config'
import { mayFollow, resolve } from './links'

function withSharedName(): StudioConfig {
  return {
    fans: [{ name: 'CPU', driven: false }],
    curves: [{ shape: 'fixed', name: 'CPU', speed: 50 }],
    temperatures: [{ type: 'sensor', name: 'CPU', sensor: 't1' }],
    speedSensors: [],
  }
}

describe('resolve', () => {
  it('reaches the item fan-control loads first when two share a name: temperatures before curves and fans', () => {
    expect(resolve(withSharedName(), 'CPU')).toEqual({ list: 'temperatures', index: 0 })
  })

  it('reaches nothing for a name no item has', () => {
    expect(resolve(withSharedName(), 'GPU')).toBeUndefined()
  })
})

describe('mayFollow', () => {
  it('lets a fan use a curve and a curve follow a temperature, not the other way round', () => {
    const config = withSharedName()
    const fan = { list: 'fans', index: 0 } as const
    const curve = { list: 'curves', index: 0 } as const
    const temperature = { list: 'temperatures', index: 0 } as const

    expect(mayFollow(config, fan, curve)).toBe(true)
    expect(mayFollow(config, fan, temperature)).toBe(false)
    expect(mayFollow(config, curve, fan)).toBe(false)
  })
})
