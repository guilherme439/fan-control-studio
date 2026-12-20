import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadPerConfig, loadPreference, storePreference } from './storage'

/** A stand-in for the window's local storage. */
function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const items = new Map<string, string>()
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
  }
}

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('preferences', () => {
  it('reads back what was stored, and the fallback for anything else', () => {
    storePreference('stored', { cardSize: 'S' })
    localStorage.setItem('damaged', '{ not json')

    expect(loadPreference('stored', {})).toEqual({ cardSize: 'S' })
    expect(loadPreference('damaged', { cardSize: 'L' })).toEqual({ cardSize: 'L' })
    expect(loadPreference('missing', { cardSize: 'L' })).toEqual({ cardSize: 'L' })
  })

  it('reads preferences saved under the installation and the configuration name by the name alone', () => {
    storePreference('per-config', { 'native/Desktop': ['Pump', 'CPU'], Quiet: ['CPU'] })

    expect(loadPerConfig('per-config')).toEqual({ Desktop: ['Pump', 'CPU'], Quiet: ['CPU'] })
  })
})
