import { describe, expect, it } from 'vitest'
import type { FixedCurve, LineCurve, Point, TwoSpeedCurve } from '../studio/config'
import { fixedSpeed, lineSpeed, normalizedPoints, pointsSpeed, twoSpeedStep } from './speeds'

// The expectations are fan-control's own unit tests (26.01).

const point = (temp: number, speed: number): Point => ({ temp, speed })

describe('pointsSpeed', () => {
  const points = [point(10, 10), point(20, 30), point(25, 20), point(30, 25), point(40, 5)]

  it('matches fan-control', () => {
    expect(pointsSpeed({ points }, 9)).toBe(10)
    expect(pointsSpeed({ points }, 50)).toBe(5)
    expect(pointsSpeed({ points }, 22)).toBe(26)
    expect(pointsSpeed({ points }, 27)).toBe(22)
    expect(pointsSpeed({ points }, 35)).toBe(15)
  })

  it('returns a point exactly on it', () => {
    expect(pointsSpeed({ points }, 20)).toBe(30)
    expect(pointsSpeed({ points }, 40)).toBe(5)
  })

  it('works on points in any order', () => {
    expect(pointsSpeed({ points: [...points].reverse() }, 22)).toBe(26)
  })

  it('uses the first of two points at one temperature, and caps speeds at 100', () => {
    const repeated = [point(60, 120), point(30, 20), point(60, 40)]
    expect(pointsSpeed({ points: repeated }, 60)).toBe(100)
    expect(pointsSpeed({ points: repeated }, 90)).toBe(100)
    expect(pointsSpeed({ points: repeated }, 45)).toBe(60)
  })

  it('is constant with one point and nothing with none', () => {
    expect(pointsSpeed({ points: [point(50, 40)] }, 10)).toBe(40)
    expect(pointsSpeed({ points: [point(50, 40)] }, 90)).toBe(40)
    expect(pointsSpeed({ points: [] }, 50)).toBeNull()
  })
})

describe('normalizedPoints', () => {
  it('sorts, keeps the first of a repeated temperature, and caps speeds', () => {
    const normalized = normalizedPoints([point(60, 150), point(30, 20), point(60, 10)])
    expect(normalized).toEqual([point(30, 20), point(60, 100)])
  })
})

describe('lineSpeed', () => {
  const line: LineCurve = { shape: 'line', name: 'l', start: point(10, 10), end: point(70, 100) }

  it('matches fan-control', () => {
    expect(lineSpeed(line, 9)).toBe(10)
    expect(lineSpeed(line, 40)).toBe(55)
    expect(lineSpeed(line, 70)).toBe(100)
  })
})

describe('twoSpeedStep', () => {
  const curve: TwoSpeedCurve = { shape: 'twoSpeed', name: 't', idle: point(40, 10), load: point(70, 100) }

  it('matches fan-control', () => {
    const state = { idle: false }
    expect(twoSpeedStep(curve, state, 55)).toBe(100)
    expect(twoSpeedStep(curve, state, 30)).toBe(10)
    expect(twoSpeedStep(curve, state, 55)).toBe(10)
    expect(twoSpeedStep(curve, state, 70)).toBe(100)
  })

  it('keeps its speed between the two temperatures, whichever way it came in', () => {
    const state = { idle: false }
    const run = (temps: number[]) => temps.map((temp) => twoSpeedStep(curve, state, temp))
    expect(run([65, 50, 41])).toEqual([100, 100, 100]) // falling, above the idle temperature
    expect(run([40])).toEqual([10]) // at the idle temperature
    expect(run([45, 60, 69])).toEqual([10, 10, 10]) // rising, below the load temperature
    expect(run([70])).toEqual([100]) // at the load temperature
    expect(run([69, 50, 41, 40, 39])).toEqual([100, 100, 100, 10, 10])
  })

  it('works on fractional temperatures, as sensors report them', () => {
    const state = { idle: true }
    expect(twoSpeedStep(curve, state, 69.9)).toBe(10)
    expect(twoSpeedStep(curve, state, 70.1)).toBe(100)
    expect(twoSpeedStep(curve, state, 40.1)).toBe(100)
    expect(twoSpeedStep(curve, state, 39.9)).toBe(10)
  })
})

describe('fixedSpeed', () => {
  const fixed = (speed: number): FixedCurve => ({ shape: 'fixed', name: 'f', speed })

  it('is the speed, or 50 for one above 100', () => {
    expect(fixedSpeed(fixed(70))).toBe(70)
    expect(fixedSpeed(fixed(101))).toBe(50)
  })
})
