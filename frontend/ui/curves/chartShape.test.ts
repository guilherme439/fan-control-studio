import { describe, expect, it } from 'vitest'
import type { Curve, LineCurve, PointsCurve, TwoSpeedCurve } from '../../studio/config'
import { chartRange, handlesOf, moveHandle, readoutAt } from './chartShape'

const points = (): PointsCurve => ({
  shape: 'points',
  name: 'p',
  points: [
    { temp: 30, speed: 20 },
    { temp: 60, speed: 50 },
    { temp: 80, speed: 100 },
  ],
})
const line = (): LineCurve => ({ shape: 'line', name: 'l', start: { temp: 40, speed: 20 }, end: { temp: 80, speed: 90 } })
const twoSpeed = (): TwoSpeedCurve => ({ shape: 'twoSpeed', name: 't', idle: { temp: 40, speed: 20 }, load: { temp: 70, speed: 100 } })

describe('chartRange', () => {
  it('shows 100 °C, or a little past the hottest point in steps of 10', () => {
    const hot: Curve = { ...line(), end: { temp: 112, speed: 90 } }

    expect(chartRange(points())).toBe(100)
    expect(chartRange(hot)).toBe(120)
  })
})

describe('handlesOf', () => {
  it("gives a two-speed curve its idle and load points, and a fixed speed one handle mid-chart", () => {
    expect(handlesOf(twoSpeed(), 100).map((handle) => handle.label)).toEqual(['Idle', 'Load'])
    expect(handlesOf({ shape: 'fixed', name: 'f', speed: 140 }, 100)).toEqual([{ key: 0, temp: 50, speed: 50 }])
  })
})

describe('moveHandle', () => {
  it('keeps a point between its neighbours, and speeds within 0 to 100', () => {
    const curve = points()

    moveHandle(curve, 1, 95, 130, 100)

    expect(curve.points[1]).toEqual({ temp: 79, speed: 100 })
  })

  it("keeps a line's ends apart, and its end at least as fast as its start", () => {
    const curve = line()

    moveHandle(curve, 1, 10, 5, 100)

    expect(curve.end).toEqual({ temp: 41, speed: 20 })
  })
})

describe('readoutAt', () => {
  it('says a two-speed curve keeps whichever speed it had between its temperatures', () => {
    expect(readoutAt(twoSpeed(), 55)).toEqual({ text: '55 °C → 20 % or 100 %, whichever it was at', speed: null })
    expect(readoutAt(twoSpeed(), 75)).toEqual({ text: '75 °C → 100 %', speed: 100 })
  })
})
