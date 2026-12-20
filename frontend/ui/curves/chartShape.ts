// What a curve's chart draws and lets the person drag: its handles, its line,
// and where a dragged handle may go.

import { fixedSpeed, lineSpeed, normalizedPoints, pointsSpeed } from '../../fan-control/speeds'
import type { Curve, Point } from '../../studio/config'

/** The hottest temperature fan-control reads. */
const TEMP_MAX = 255
/** The temperature range a chart shows at least. */
const DEFAULT_RANGE = 100

export interface Handle {
  key: number
  temp: number
  speed: number
  label?: string
}

/** The widest temperature the chart shows: 100 °C, unless the curve goes past it. */
export function chartRange(curve: Curve): number {
  const temps = curveTemps(curve)
  const max = Math.max(0, ...temps)
  return max <= DEFAULT_RANGE ? DEFAULT_RANGE : Math.min(TEMP_MAX, Math.ceil((max + 5) / 10) * 10)
}

/** The points the person drags. A fixed speed's one handle sits mid-chart. */
export function handlesOf(curve: Curve, range: number): Handle[] {
  switch (curve.shape) {
    case 'points':
      return curve.points.map((point, key) => ({ key, ...point }))
    case 'line':
      return [
        { key: 0, ...curve.start, label: 'Start' },
        { key: 1, ...curve.end, label: 'End' },
      ]
    case 'twoSpeed':
      return [
        { key: 0, ...curve.idle, label: 'Idle' },
        { key: 1, ...curve.load, label: 'Load' },
      ]
    case 'fixed':
      return [{ key: 0, temp: range / 2, speed: fixedSpeed(curve) }]
  }
}

/** The line through the curve's points, before it goes flat at both ends.
 * A two-speed curve has none: it is drawn as its two levels. */
export function lineOf(curve: Curve, range: number): Point[] {
  switch (curve.shape) {
    case 'points':
      return normalizedPoints(curve.points)
    case 'line':
      return [curve.start, curve.end]
    case 'fixed':
      return [
        { temp: 0, speed: fixedSpeed(curve) },
        { temp: range, speed: fixedSpeed(curve) },
      ]
    case 'twoSpeed':
      return []
  }
}

/** Moves a handle to where it may go: points keep their order, ends stay
 * apart, speeds stay within 0 to 100. */
export function moveHandle(curve: Curve, key: number, temp: number, speed: number, range: number): void {
  speed = clamp(speed, 0, 100)
  switch (curve.shape) {
    case 'points': {
      const order = temperatureOrder(curve.points)
      const place = order.indexOf(key)
      const low = place > 0 ? curve.points[order[place - 1]].temp + 1 : 0
      const high = place < order.length - 1 ? curve.points[order[place + 1]].temp - 1 : range
      curve.points[key].temp = clamp(temp, low, Math.max(low, high))
      curve.points[key].speed = speed
      return
    }
    case 'line': {
      const { start, end } = curve
      if (key === 0) {
        start.temp = clamp(temp, 0, end.temp - 1)
        start.speed = clamp(speed, 0, end.speed)
      } else {
        end.temp = clamp(temp, start.temp + 1, range)
        end.speed = clamp(speed, start.speed, 100)
      }
      return
    }
    case 'twoSpeed': {
      const { idle, load } = curve
      if (key === 0) {
        idle.temp = clamp(temp, 0, load.temp - 1)
        idle.speed = speed
      } else {
        load.temp = clamp(temp, idle.temp + 1, range)
        load.speed = speed
      }
      return
    }
    case 'fixed':
      curve.speed = speed
      return
  }
}

export interface Readout {
  text: string
  /** The speed to mark on the chart, when there is one. */
  speed: number | null
}

/** What the curve does at `temp`. */
export function readoutAt(curve: Curve, temp: number): Readout | null {
  const at = (speed: number): Readout => ({ text: `${temp} °C → ${speed} %`, speed })
  switch (curve.shape) {
    case 'points': {
      const speed = pointsSpeed(curve, temp)
      return speed === null ? null : at(speed)
    }
    case 'line':
      return at(lineSpeed(curve, temp))
    case 'fixed':
      return at(fixedSpeed(curve))
    case 'twoSpeed': {
      const { idle, load } = curve
      if (temp <= idle.temp) return at(idle.speed)
      if (temp >= load.temp) return at(load.speed)
      return { text: `${temp} °C → ${idle.speed} % or ${load.speed} %, whichever it was at`, speed: null }
    }
  }
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

function curveTemps(curve: Curve): number[] {
  switch (curve.shape) {
    case 'points':
      return curve.points.map((point) => point.temp)
    case 'line':
      return [curve.end.temp]
    case 'twoSpeed':
      return [curve.load.temp]
    case 'fixed':
      return [0]
  }
}

/** The indexes of `points` in temperature order. */
function temperatureOrder(points: Point[]): number[] {
  return points.map((_, index) => index).sort((a, b) => points[a].temp - points[b].temp || a - b)
}
