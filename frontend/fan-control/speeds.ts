// How fan-control turns a temperature into a fan speed (fan-control 26.01,
// `data/src/config/*.rs`): flat beyond the first and the last points, and
// speeds cut to whole percents.

import type { FixedCurve, LineCurve, Point, PointsCurve, TwoSpeedCurve } from '../studio/config'

/** The points fan-control works with: sorted, one per temperature (the first
 * one given wins), speeds capped at 100. */
export function normalizedPoints(points: Point[]): Point[] {
  const seen = new Set<number>()
  const normalized: Point[] = []
  for (const point of points) {
    if (seen.has(point.temp)) continue
    seen.add(point.temp)
    normalized.push({ temp: point.temp, speed: Math.min(point.speed, 100) })
  }
  return normalized.sort((a, b) => a.temp - b.temp)
}

/** The speed at `temp`, or null for a curve with no points, which fan-control does not run. */
export function pointsSpeed(curve: Pick<PointsCurve, 'points'>, temp: number): number | null {
  const points = normalizedPoints(curve.points)
  if (points.length === 0) return null
  const first = points[0]
  const last = points[points.length - 1]
  if (temp <= first.temp) return first.speed
  if (temp >= last.temp) return last.speed
  for (let i = 0; i < points.length - 1; i++) {
    const below = points[i]
    const above = points[i + 1]
    if (temp === below.temp) return below.speed
    if (temp > below.temp && temp < above.temp) return between(below, above, temp)
  }
  return last.speed
}

export function lineSpeed(curve: LineCurve, temp: number): number {
  if (temp <= curve.start.temp) return curve.start.speed
  if (temp >= curve.end.temp) return curve.end.speed
  return between(curve.start, curve.end, temp)
}

/** fan-control replaces a fixed speed above 100 with 50. */
export function fixedSpeed(curve: FixedCurve): number {
  return curve.speed > 100 ? 50 : curve.speed
}

/** Whether a two-speed curve last settled at its idle speed. fan-control
 * starts every two-speed curve at its load speed. */
export interface TwoSpeedState {
  idle: boolean
}

/** One step of a two-speed curve, as fan-control runs it on each update. */
export function twoSpeedStep(curve: TwoSpeedCurve, state: TwoSpeedState, temp: number): number {
  if (state.idle) {
    if (temp < curve.load.temp) return curve.idle.speed
    state.idle = false
    return curve.load.speed
  }
  if (temp > curve.idle.temp) return curve.load.speed
  state.idle = true
  return curve.idle.speed
}

function between(below: Point, above: Point, temp: number): number {
  const slope = (above.speed - below.speed) / (above.temp - below.temp)
  return Math.trunc(below.speed + slope * (temp - below.temp))
}
