import { afterEach, describe, expect, it, vi } from 'vitest'
import { toasts } from './toasts.svelte'

afterEach(() => {
  vi.useRealTimers()
})

describe('toasts', () => {
  it('keeps errors up longest, and toasts with an action longer than plain ones', () => {
    vi.useFakeTimers()
    const messages = () => toasts.list.map((toast) => toast.message)

    toasts.show('info', 'Saved.')
    toasts.show('info', 'Deleted.', { label: 'Undo', run: () => {} })
    toasts.show('error', 'Failed.')

    vi.advanceTimersByTime(4500)
    expect(messages()).toEqual(['Deleted.', 'Failed.'])
    vi.advanceTimersByTime(3500)
    expect(messages()).toEqual(['Failed.'])
    vi.advanceTimersByTime(1000)
    expect(messages()).toEqual([])
  })
})
