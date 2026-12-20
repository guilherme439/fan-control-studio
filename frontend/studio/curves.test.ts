import { describe, expect, it } from 'vitest'
import { lineSpeed, pointsSpeed } from '../fan-control/speeds'
import { emptyConfig, type LineCurve, type PointsCurve, type StudioConfig } from './config'
import { addCurve, addPointInWidestGap, convertToPoints, duplicateCurve, lineToPoints } from './curves'

function withCurves(): StudioConfig {
  const config = emptyConfig()
  config.curves.push(
    { shape: 'points', name: 'Case curve', temperature: 'Hottest', points: [{ temp: 40, speed: 30 }] },
    { shape: 'line', name: 'CPU curve', temperature: 'CPU', start: { temp: 40, speed: 20 }, end: { temp: 80, speed: 100 } },
  )
  config.fans.push({ name: 'CPU Fan', curve: 'CPU curve', driven: true })
  return config
}

const names = (config: StudioConfig) => config.curves.map((curve) => curve.name)

describe('addCurve', () => {
  it('adds a curve of the shape asked for, with a free name', () => {
    const config = withCurves()

    const ref = addCurve(config, 'points')
    const added = config.curves[ref.index] as PointsCurve

    expect(added.name).toBe('New curve')
    expect(added.points.length).toBeGreaterThan(1)
    expect(config.curves[addCurve(config, 'points').index].name).toBe('New curve 2')
  })
})

describe('duplicateCurve', () => {
  it('copies a curve right after the original, sharing nothing with it', () => {
    const config = withCurves()

    const ref = duplicateCurve(config, 0)
    ;(config.curves[1] as PointsCurve).points[0].speed = 99

    expect(ref).toEqual({ list: 'curves', index: 1 })
    expect(names(config)).toEqual(['Case curve', 'Case curve copy', 'CPU curve'])
    expect((config.curves[0] as PointsCurve).points[0].speed).toBe(30)
  })

  it('names a copy of a copy, and a second copy, without clashing', () => {
    const config = withCurves()

    duplicateCurve(config, 0)
    duplicateCurve(config, 0)
    duplicateCurve(config, 1)

    expect(names(config)).toEqual(['Case curve', 'Case curve copy 2', 'Case curve copy 2 copy', 'Case curve copy', 'CPU curve'])
  })
})

describe('lineToPoints', () => {
  it('gives the same speed at every temperature, for every line fan-control runs as written', () => {
    // Rising, flat, and a step (both temperatures equal), at the ends of the range too.
    const ends: [number, number, number, number][] = [
      [40, 20, 80, 100],
      [0, 0, 100, 100],
      [30, 50, 31, 51],
      [50, 60, 90, 60],
      [60, 20, 60, 90],
      [100, 10, 100, 100],
      [0, 30, 0, 70],
      [255, 40, 255, 100],
    ]
    for (const [startTemp, startSpeed, endTemp, endSpeed] of ends) {
      const start = { temp: startTemp, speed: startSpeed }
      const end = { temp: endTemp, speed: endSpeed }
      const line: LineCurve = { shape: 'line', name: 'L', temperature: 'CPU', start, end }

      const points = lineToPoints(line)
      const temps = new Set(points.points.map((point) => point.temp))

      expect(points.temperature).toBe('CPU')
      expect(temps.size, 'no two points at one temperature').toBe(points.points.length)
      for (let temp = 0; temp <= 255; temp++) {
        expect(pointsSpeed(points, temp), `${JSON.stringify(line)} at ${temp} °C`).toBe(lineSpeed(line, temp))
      }
    }
  })
})

describe('convertToPoints', () => {
  it('turns a line into the points curve that behaves the same, in its place, keeping its links', () => {
    const config = withCurves()
    const line = config.curves[1] as LineCurve

    convertToPoints(config, 1)
    const converted = config.curves[1] as PointsCurve

    expect(converted.shape).toBe('points')
    expect(names(config)).toEqual(['Case curve', 'CPU curve'])
    expect(config.fans[0].curve).toBe('CPU curve')
    for (let temp = 0; temp <= 110; temp++) expect(pointsSpeed(converted, temp)).toBe(lineSpeed(line, temp))
  })
})

describe('addPointInWidestGap', () => {
  const pointsCurve = (...temps: [number, number][]): PointsCurve => ({
    shape: 'points',
    name: 'c',
    points: temps.map(([temp, speed]) => ({ temp, speed })),
  })

  it('adds a point halfway along the widest gap, and returns where it lands', () => {
    const curve = pointsCurve([30, 20], [40, 30], [80, 100])

    expect(addPointInWidestGap(curve)).toBe(2)
    expect(curve.points).toEqual([
      { temp: 30, speed: 20 },
      { temp: 40, speed: 30 },
      { temp: 60, speed: 65 },
      { temp: 80, speed: 100 },
    ])
  })

  it('adds a point 20 °C from a lone point, toward the middle of the chart', () => {
    const cool = pointsCurve([30, 40])
    const hot = pointsCurve([70, 40])

    addPointInWidestGap(cool)
    addPointInWidestGap(hot)

    expect(cool.points[1]).toEqual({ temp: 50, speed: 40 })
    expect(hot.points[0]).toEqual({ temp: 50, speed: 40 })
  })

  it('adds nothing when no two points are far enough apart', () => {
    const curve = pointsCurve([40, 20], [41, 30])

    expect(addPointInWidestGap(curve)).toBeNull()
    expect(curve.points).toHaveLength(2)
  })
})
