import { describe, expect, it } from 'vitest'
import { flatSpeed, graphSpeed, linearSpeed, normalizedPoints, targetStep } from './evaluate'
import type { Linear, Target } from './types'

// The expectations are fan-control's own unit tests (26.01), so the drawing
// matches what fan-control does.

describe('graphSpeed', () => {
  const graph = {
    coord: [
      { temp: 10, percent: 10 },
      { temp: 20, percent: 30 },
      { temp: 25, percent: 20 },
      { temp: 30, percent: 25 },
      { temp: 40, percent: 5 },
    ],
  }

  it('matches fan-control', () => {
    expect(graphSpeed(graph, 9)).toBe(10)
    expect(graphSpeed(graph, 50)).toBe(5)
    expect(graphSpeed(graph, 22)).toBe(26)
    expect(graphSpeed(graph, 27)).toBe(22)
    expect(graphSpeed(graph, 35)).toBe(15)
  })

  it('returns a point exactly on it', () => {
    expect(graphSpeed(graph, 20)).toBe(30)
    expect(graphSpeed(graph, 40)).toBe(5)
  })

  it('works on points in any order', () => {
    expect(graphSpeed({ coord: [...graph.coord].reverse() }, 22)).toBe(26)
  })

  it('uses the first of two points at one temperature, and caps speeds at 100', () => {
    const coord = [
      { temp: 60, percent: 120 },
      { temp: 30, percent: 20 },
      { temp: 60, percent: 40 },
    ]
    expect(graphSpeed({ coord }, 60)).toBe(100)
    expect(graphSpeed({ coord }, 90)).toBe(100)
    expect(graphSpeed({ coord }, 45)).toBe(60)
  })

  it('is constant with one point and nothing with none', () => {
    expect(graphSpeed({ coord: [{ temp: 50, percent: 40 }] }, 10)).toBe(40)
    expect(graphSpeed({ coord: [{ temp: 50, percent: 40 }] }, 90)).toBe(40)
    expect(graphSpeed({ coord: [] }, 50)).toBeNull()
  })
})

describe('normalizedPoints', () => {
  it('sorts, keeps the first of a repeated temperature, and caps speeds', () => {
    expect(
      normalizedPoints([
        { temp: 60, percent: 150 },
        { temp: 30, percent: 20 },
        { temp: 60, percent: 10 },
      ]),
    ).toEqual([
      { temp: 30, percent: 20 },
      { temp: 60, percent: 100 },
    ])
  })
})

describe('linearSpeed', () => {
  const linear: Linear = { name: 'l', minTemp: 10, minSpeed: 10, maxTemp: 70, maxSpeed: 100 }
  it('matches fan-control', () => {
    expect(linearSpeed(linear, 9)).toBe(10)
    expect(linearSpeed(linear, 40)).toBe(55)
    expect(linearSpeed(linear, 70)).toBe(100)
  })
})

describe('targetStep', () => {
  const target: Target = { name: 't', idleTemp: 40, idleSpeed: 10, loadTemp: 70, loadSpeed: 100 }
  it('matches fan-control', () => {
    const state = { idle: false }
    expect(targetStep(target, state, 55)).toBe(100)
    expect(targetStep(target, state, 30)).toBe(10)
    expect(targetStep(target, state, 55)).toBe(10)
    expect(targetStep(target, state, 70)).toBe(100)
  })

  it('keeps its speed through the band between the two temperatures, whichever way it came in', () => {
    // fan-control starts in the load state.
    const state = { idle: false }
    const run = (temps: number[]) => temps.map((t) => targetStep(target, state, t))
    expect(run([65, 50, 41])).toEqual([100, 100, 100]) // falling, still above idle
    expect(run([40])).toEqual([10]) // at idleTemp: back to idle
    expect(run([45, 60, 69])).toEqual([10, 10, 10]) // rising through the band
    expect(run([70])).toEqual([100]) // at loadTemp: load
    expect(run([69, 50, 41, 40, 39])).toEqual([100, 100, 100, 10, 10])
  })

  it('works on fractional temperatures, as sensors report them', () => {
    const state = { idle: true }
    expect(targetStep(target, state, 69.9)).toBe(10)
    expect(targetStep(target, state, 70.1)).toBe(100)
    expect(targetStep(target, state, 40.1)).toBe(100)
    expect(targetStep(target, state, 39.9)).toBe(10)
  })
})

describe('flatSpeed', () => {
  it('is the value, or 50 for one fan-control would not accept', () => {
    expect(flatSpeed({ name: 'f', value: 70 })).toBe(70)
    expect(flatSpeed({ name: 'f', value: 101 })).toBe(50)
  })
})
