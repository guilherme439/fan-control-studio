// How fan-control turns a temperature into a fan speed, for drawing.
//
// fan-control does the real work; these only draw it. They follow its rules
// (fan-control 26.01, `data/src/config/*.rs`) so a curve looks here the way
// it behaves there: flat beyond the first and last points, and speeds cut to
// whole percents.

import type { Coord, Flat, Graph, Linear, Target } from './types'

/** The points fan-control works with: sorted, one per temperature (the first
 * one given wins, as in fan-control's set), speeds capped at 100. */
export function normalizedPoints(coords: Coord[]): Coord[] {
  const seen = new Set<number>()
  const points: Coord[] = []
  for (const c of coords) {
    if (seen.has(c.temp)) continue
    seen.add(c.temp)
    points.push({ temp: c.temp, percent: Math.min(c.percent, 100) })
  }
  return points.sort((a, b) => a.temp - b.temp)
}

function between(a: Coord, b: Coord, temp: number): number {
  return Math.trunc(a.percent + ((b.percent - a.percent) * (temp - a.temp)) / (b.temp - a.temp))
}

/** A Graph's speed at `temp`, or null for a graph with no points (which
 * fan-control treats as broken and does not run). */
export function graphSpeed(graph: Pick<Graph, 'coord'>, temp: number): number | null {
  const points = normalizedPoints(graph.coord)
  if (points.length === 0) return null
  const first = points[0]
  const last = points[points.length - 1]
  if (temp <= first.temp) return first.percent
  if (temp >= last.temp) return last.percent
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    if (temp === a.temp) return a.percent
    if (temp > a.temp && temp < b.temp) return between(a, b, temp)
  }
  return last.percent
}

export function linearSpeed(l: Linear, temp: number): number {
  if (temp <= l.minTemp) return l.minSpeed
  if (temp >= l.maxTemp) return l.maxSpeed
  return between({ temp: l.minTemp, percent: l.minSpeed }, { temp: l.maxTemp, percent: l.maxSpeed }, temp)
}

export function flatSpeed(f: Flat): number {
  // fan-control replaces an out-of-range speed with 50 when it loads one.
  return f.value > 100 ? 50 : f.value
}

/** A Target's state: whether it last settled at idle speed. fan-control
 * starts every Target in the load state. */
export interface TargetState {
  idle: boolean
}

/** One step of a Target, as fan-control runs it each update. */
export function targetStep(t: Target, state: TargetState, temp: number): number {
  if (state.idle) {
    if (temp < t.loadTemp) return t.idleSpeed
    state.idle = false
    return t.loadSpeed
  }
  if (temp > t.idleTemp) return t.loadSpeed
  state.idle = true
  return t.idleSpeed
}

/** A plain-language account of a Target, which a single line cannot draw. */
export function describeTarget(t: Target): string {
  return `Runs at ${t.idleSpeed}% until the temperature reaches ${t.loadTemp} °C, then at ${t.loadSpeed}% until it falls back to ${t.idleTemp} °C.`
}
