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
})

describe('flatSpeed', () => {
  it('is the value, or 50 for one fan-control would not accept', () => {
    expect(flatSpeed({ name: 'f', value: 70 })).toBe(70)
    expect(flatSpeed({ name: 'f', value: 101 })).toBe(50)
  })
})
