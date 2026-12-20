// Adding, copying and reshaping curves.

import type { Curve, CurveShape, ItemRef, LineCurve, Point, PointsCurve, StudioConfig } from './config'
import { CURVE_SHAPES } from './labels'
import { uniqueName } from './names'

/** The hottest temperature fan-control reads. */
const TEMP_MAX = 255

/** A new curve with a reasonable starting shape. */
export function newCurve(shape: CurveShape, name: string): Curve {
  switch (shape) {
    case 'points':
      return { shape, name, points: [point(30, 20), point(50, 35), point(70, 70), point(85, 100)] }
    case 'line':
      return { shape, name, start: point(40, 20), end: point(80, 100) }
    case 'twoSpeed':
      return { shape, name, idle: point(40, 20), load: point(70, 100) }
    case 'fixed':
      return { shape, name, speed: 50 }
  }
}

export function addCurve(config: StudioConfig, shape: CurveShape): ItemRef {
  config.curves.push(newCurve(shape, uniqueName(config, CURVE_SHAPES[shape].newName)))
  return { list: 'curves', index: config.curves.length - 1 }
}

/** A copy of the curve at `index`, right after it. */
export function duplicateCurve(config: StudioConfig, index: number): ItemRef {
  // Through JSON, which copies a reactive proxy as plainly as an object.
  const copy: Curve = JSON.parse(JSON.stringify(config.curves[index]))
  copy.name = uniqueName(config, `${copy.name} copy`)
  config.curves.splice(index + 1, 0, copy)
  return { list: 'curves', index: index + 1 }
}

/** A line as the points curve that gives the same speed at every temperature. */
export function lineToPoints(line: LineCurve): PointsCurve {
  const points = [{ ...line.start }]
  if (line.end.temp !== line.start.temp) points.push({ ...line.end })
  // With both temperatures the same, a line is a step: its start speed up to
  // that temperature, its end speed above it. Two points at one temperature
  // would collapse into one, so the end goes a degree higher. At the hottest
  // temperature there is no higher, and the start speed is all it runs.
  else if (line.end.temp < TEMP_MAX) points.push({ temp: line.end.temp + 1, speed: line.end.speed })
  const curve: PointsCurve = { shape: 'points', name: line.name, points }
  if (line.temperature) curve.temperature = line.temperature
  return curve
}

/** Turns the line at `index` into the points curve that behaves the same, in its place. */
export function convertToPoints(config: StudioConfig, index: number): void {
  const curve = config.curves[index]
  if (curve.shape === 'line') config.curves[index] = lineToPoints(curve)
}

/** Adds a point in the middle of the widest gap between two points, on the
 * line between them, and returns its index once sorted. Null when no two
 * points are far enough apart. */
export function addPointInWidestGap(curve: PointsCurve): number | null {
  const added = pointForWidestGap(curve.points)
  if (!added) return null
  curve.points.push(added)
  curve.points.sort((a, b) => a.temp - b.temp)
  // By temperature: in a reactive configuration the array holds a proxy of `added`, not `added` itself.
  return curve.points.findIndex((point) => point.temp === added.temp)
}

function pointForWidestGap(points: Point[]): Point | null {
  const sorted = [...points].sort((a, b) => a.temp - b.temp)
  if (sorted.length === 0) return point(50, 50)
  if (sorted.length === 1) {
    const only = sorted[0]
    return point(only.temp >= 50 ? Math.max(0, only.temp - 20) : only.temp + 20, only.speed)
  }
  let widest = 0
  for (let i = 1; i < sorted.length - 1; i++) {
    if (sorted[i + 1].temp - sorted[i].temp > sorted[widest + 1].temp - sorted[widest].temp) widest = i
  }
  const [below, above] = [sorted[widest], sorted[widest + 1]]
  if (above.temp - below.temp < 2) return null
  return point(Math.round((below.temp + above.temp) / 2), Math.round((below.speed + above.speed) / 2))
}

function point(temp: number, speed: number): Point {
  return { temp, speed }
}
