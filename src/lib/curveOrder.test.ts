import { beforeEach, describe, expect, it, vi } from 'vitest'

type CurveOrder = (typeof import('./curveOrder.svelte'))['curveOrder']

let curveOrder: CurveOrder

const KEY = 'flatpak/Desktop'

/** Curves as `arrange` sees them: anything with a name. */
function curves(...names: string[]): { name: string }[] {
  return names.map((name) => ({ name }))
}

function arranged(key: string, ...names: string[]): string[] {
  return curveOrder.arrange(key, curves(...names), (c) => c.name).map((c) => c.name)
}

beforeEach(async () => {
  vi.resetModules()
  globalThis.localStorage?.clear()
  ;({ curveOrder } = await import('./curveOrder.svelte'))
})

describe('curve order', () => {
  it('keeps the order it is given when it has none saved', () => {
    expect(arranged(KEY, 'CPU', 'Case', 'Pump')).toEqual(['CPU', 'Case', 'Pump'])
  })

  it('puts curves in the saved order, and curves it has no place for after them', () => {
    curveOrder.set(KEY, ['Pump', 'CPU'])

    expect(arranged(KEY, 'CPU', 'Case', 'Pump', 'GPU')).toEqual(['Pump', 'CPU', 'Case', 'GPU'])
  })

  it('keeps a renamed curve in its place, and the old name in its place too', () => {
    curveOrder.set(KEY, ['Pump', 'CPU', 'Case'])

    curveOrder.rename(KEY, 'CPU', 'Processor')

    expect(arranged(KEY, 'Case', 'Processor', 'Pump')).toEqual(['Pump', 'Processor', 'Case'])
    expect(arranged(KEY, 'Case', 'CPU', 'Pump')).toEqual(['Pump', 'CPU', 'Case'])
  })

  it('follows a configuration that is copied, renamed or deleted', () => {
    const copy = 'flatpak/Desktop copy'
    const renamed = 'flatpak/Quiet'
    curveOrder.set(KEY, ['Pump', 'CPU'])

    curveOrder.copyConfig(KEY, copy)
    curveOrder.moveConfig(KEY, renamed)
    curveOrder.dropConfig(copy)

    expect(arranged(renamed, 'CPU', 'Pump')).toEqual(['Pump', 'CPU'])
    expect(arranged(KEY, 'CPU', 'Pump')).toEqual(['CPU', 'Pump'])
    expect(arranged(copy, 'CPU', 'Pump')).toEqual(['CPU', 'Pump'])
  })
})
