import { afterEach, describe, expect, it, vi } from 'vitest'
import { navigation } from './navigation.svelte'

afterEach(() => {
  vi.useRealTimers()
})

describe('reveal', () => {
  it('shows an item on its tab, then forgets it, without a later reveal being cut short', () => {
    vi.useFakeTimers()

    navigation.reveal('temperature', 'CPU')
    expect(navigation.tab).toBe('temperatures')
    expect(navigation.revealed).toEqual({ type: 'temperature', name: 'CPU' })

    vi.advanceTimersByTime(1000)
    navigation.reveal('fan', 'CPU Fan')
    expect(navigation.tab).toBe('curves')

    vi.advanceTimersByTime(800) // the first one's time is up
    expect(navigation.revealed).toEqual({ type: 'fan', name: 'CPU Fan' })

    vi.advanceTimersByTime(900)
    expect(navigation.revealed).toBeNull()
  })
})
