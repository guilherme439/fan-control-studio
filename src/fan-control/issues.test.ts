import { describe, expect, it } from 'vitest'
import type { Curve, Hardware, ItemList, LineCurve, Point, PointsCurve, StudioConfig } from '../studio/config'
import { toHardware } from './hardware'
import { findIssues } from './issues'

/** A fan using a curve that follows a sensor, all on this computer. */
function sound(): StudioConfig {
  return {
    fans: [{ name: 'CPU Fan', output: 'c1', curve: 'Curve', driven: true }],
    curves: [{ shape: 'points', name: 'Curve', temperature: 'CPU', points: [point(40, 30), point(80, 100)] }],
    temperatures: [{ type: 'sensor', name: 'CPU', sensor: 't1' }],
    speedSensors: [],
  }
}

const hardware: Hardware = toHardware({
  Control: [{ name: 'CPU Fan', id: 'c1' }],
  Fan: [],
  Temp: [{ name: 'CPU', id: 't1' }],
})

function point(temp: number, speed: number): Point {
  return { temp, speed }
}

const pointsOf = (config: StudioConfig) => (config.curves[0] as PointsCurve).points
const messages = (config: StudioConfig, list: Hardware | null = null) =>
  findIssues(config, list).map((issue) => `${issue.severity}: ${issue.message}`)

/** The severities of the issues about one item. */
const about = (config: StudioConfig, list: ItemList, index: number, withHardware: Hardware | null = null) =>
  findIssues(config, withHardware)
    .filter((issue) => issue.item.list === list && issue.item.index === index)
    .map((issue) => issue.severity)

/** The severities of the issues about a curve added to a sound configuration. */
const aboutCurve = (curve: Curve) => {
  const config = sound()
  config.curves.push(curve)
  return about(config, 'curves', 1)
}

describe('findIssues', () => {
  it('has nothing to say about a sound configuration', () => {
    expect(findIssues(sound(), hardware)).toEqual([])
  })

  it('refuses a name two items share', () => {
    const config = sound()
    config.curves.push({ shape: 'fixed', name: 'CPU', speed: 50 })

    expect(findIssues(config, null)).toEqual([
      {
        severity: 'error',
        message: '"CPU" is the name of two items. fan-control would rename one, and links to it could reach the wrong one.',
        item: { list: 'temperatures', index: 0 },
      },
    ])
  })

  it('warns about links fan-control will ignore', () => {
    const config = sound()
    config.fans[0].curve = 'Missing'
    ;(config.curves[0] as PointsCurve).temperature = 'CPU Fan'

    expect(messages(config)).toEqual([
      'warning: "CPU Fan" uses "Missing", which does not exist. fan-control will ignore the link.',
      'warning: "Curve" cannot follow "CPU Fan" (a fan). fan-control will ignore the link.',
    ])
  })

  it('warns about hardware this computer does not have, only when it knows', () => {
    const config = sound()
    config.fans[0].output = 'other-machine'

    expect(messages(config, hardware)).toEqual([
      'warning: "CPU Fan" uses a fan output this computer does not have (other-machine).',
    ])
    expect(findIssues(config, null)).toEqual([])
  })

  it('warns about a two-speed curve that would keep switching', () => {
    const config = sound()
    config.curves.push({ shape: 'twoSpeed', name: 'T', temperature: 'CPU', idle: point(70, 20), load: point(60, 100) })

    expect(messages(config)).toEqual([
      'warning: "T" goes back to idle speed at or above the temperature that leaves it, so it will keep switching.',
    ])
  })

  it('warns about a curve that follows no temperature', () => {
    const config = sound()
    delete (config.curves[0] as PointsCurve).temperature

    expect(messages(config)).toEqual(['warning: "Curve" follows no temperature, so it has no effect.'])
  })
})

// One rule at a time: the case that must be caught, and the nearest case that must not be.
describe('findIssues, rule by rule', () => {
  it('refuses an item with a blank name, but not a name with spaces inside', () => {
    const config = sound()
    config.curves.push({ shape: 'fixed', name: '  ', speed: 50 }, { shape: 'fixed', name: 'Pump speed', speed: 50 })

    expect(about(config, 'curves', 1)).toEqual(['error'])
    expect(about(config, 'curves', 2)).toEqual([])
    expect(messages(config)).toEqual(['error: A fixed speed has no name.'])
  })

  it('treats names as different when only their case differs, as fan-control does', () => {
    const config = sound()
    config.curves.push({ shape: 'fixed', name: 'cpu', speed: 50 })

    expect(findIssues(config, null)).toEqual([])
  })

  it('lets a combination take sensors, but not another combination or a curve', () => {
    const config = sound()
    config.temperatures.push(
      { type: 'combined', name: 'Hottest', combine: 'hottest', of: ['CPU'] },
      { type: 'combined', name: 'Nested', combine: 'hottest', of: ['Hottest'] },
      { type: 'combined', name: 'Odd', combine: 'average', of: ['Curve'] },
    )

    expect(about(config, 'temperatures', 1)).toEqual([])
    expect(about(config, 'temperatures', 2)).toEqual(['warning'])
    expect(about(config, 'temperatures', 3)).toEqual(['warning'])
  })

  it('lets a curve follow a combination, and a fan use any curve but not a temperature', () => {
    const config = sound()
    config.temperatures.push({ type: 'combined', name: 'Hottest', combine: 'hottest', of: ['CPU'] })
    ;(config.curves[0] as PointsCurve).temperature = 'Hottest'
    config.curves.push({ shape: 'fixed', name: 'Pump', speed: 100 })
    config.fans.push({ name: 'Pump Fan', output: 'c2', curve: 'Pump', driven: true }, { name: 'Odd Fan', output: 'c3', curve: 'CPU', driven: true })

    expect(about(config, 'curves', 0)).toEqual([])
    expect(about(config, 'fans', 1)).toEqual([])
    expect(about(config, 'fans', 2)).toEqual(['warning'])
  })

  it('warns about a temperature without a sensor, or with one this computer lacks', () => {
    const config = sound()
    config.temperatures.push({ type: 'sensor', name: 'Nothing' }, { type: 'sensor', name: 'Elsewhere', sensor: 'linux-only' })

    expect(about(config, 'temperatures', 1)).toEqual(['warning'])
    expect(about(config, 'temperatures', 2, hardware)).toEqual(['warning'])
    expect(about(config, 'temperatures', 2)).toEqual([])
  })

  it('warns about a speed sensor this computer lacks, but not one with no sensor', () => {
    const config = sound()
    config.speedSensors.push({ name: 'CPU speed', sensor: 'f-elsewhere' }, { name: 'Unknown speed' })

    expect(about(config, 'speedSensors', 0, hardware)).toEqual(['warning'])
    expect(about(config, 'speedSensors', 1, hardware)).toEqual([])
  })

  it('warns about a combination of nothing', () => {
    const config = sound()
    config.temperatures.push(
      { type: 'combined', name: 'Empty', combine: 'hottest', of: [] },
      { type: 'combined', name: 'One', combine: 'hottest', of: ['CPU'] },
    )

    expect(about(config, 'temperatures', 1)).toEqual(['warning'])
    expect(about(config, 'temperatures', 2)).toEqual([])
  })

  it('warns about a curve with no points', () => {
    const config = sound()
    ;(config.curves[0] as PointsCurve).points = []

    expect(about(config, 'curves', 0)).toEqual(['warning'])
  })

  it('accepts points up to 255 but refuses fractions and values past it', () => {
    const edge = sound()
    ;(edge.curves[0] as PointsCurve).points = [point(0, 0), point(255, 100)]
    expect(about(edge, 'curves', 0)).toEqual([])

    for (const outside of [point(256, 50), point(40.5, 50), point(40, -1), point(40, 256)]) {
      const config = sound()
      ;(config.curves[0] as PointsCurve).points = [outside]
      expect(about(config, 'curves', 0), JSON.stringify(outside)).toEqual(['error'])
    }
  })

  it('warns about a point above 100 % and two points at one temperature', () => {
    const config = sound()

    pointsOf(config).splice(0, 2, point(40, 101))
    expect(about(config, 'curves', 0)).toEqual(['warning'])

    pointsOf(config).splice(0, 1, point(40, 100), point(40, 50))
    expect(messages(config)).toEqual(['warning: "Curve" has two points at 40 °C; fan-control keeps one.'])
  })

  it('checks a line the way fan-control resets one', () => {
    const line = (start: Point, end: Point): LineCurve => ({ shape: 'line', name: 'L', temperature: 'CPU', start, end })

    expect(aboutCurve(line(point(40, 20), point(80, 100)))).toEqual([])
    expect(aboutCurve(line(point(60, 20), point(60, 90)))).toEqual([]) // a step: fan-control keeps it
    expect(aboutCurve(line(point(40, 50), point(80, 50)))).toEqual([]) // flat: kept too
    expect(aboutCurve(line(point(80, 20), point(40, 100)))).toEqual(['warning'])
    expect(aboutCurve(line(point(40, 100), point(80, 20)))).toEqual(['warning'])
    expect(aboutCurve(line(point(40, 20), point(80, 101)))).toEqual(['warning'])
    expect(aboutCurve(line(point(40, 20), point(256, 100)))).toEqual(['error'])
  })

  it('checks a two-speed curve: going back to idle at or above where it leaves idle', () => {
    const twoSpeed = (idleTemp: number, loadTemp: number, loadSpeed = 100): Curve => ({
      shape: 'twoSpeed',
      name: 'T',
      temperature: 'CPU',
      idle: point(idleTemp, 20),
      load: point(loadTemp, loadSpeed),
    })

    expect(aboutCurve(twoSpeed(59, 60))).toEqual([])
    expect(aboutCurve(twoSpeed(60, 60))).toEqual(['warning'])
    expect(aboutCurve(twoSpeed(40, 70, 101))).toEqual(['warning'])
    expect(aboutCurve(twoSpeed(40, 70, 256))).toEqual(['error'])
  })

  it("checks a fixed speed against fan-control's 16-bit limit, and its use of 50 % above 100", () => {
    const fixed = (speed: number): Curve => ({ shape: 'fixed', name: 'F', speed })

    expect(aboutCurve(fixed(100))).toEqual([])
    expect(aboutCurve(fixed(101))).toEqual(['warning'])
    expect(aboutCurve(fixed(65535))).toEqual(['warning'])
    expect(aboutCurve(fixed(65536))).toEqual(['error'])
    expect(aboutCurve(fixed(-1))).toEqual(['error'])
    expect(aboutCurve(fixed(50.5))).toEqual(['error'])
  })

  it('does not report a fan that uses nothing', () => {
    const config = sound()
    delete config.fans[0].curve
    config.fans[0].driven = false

    expect(findIssues(config, hardware)).toEqual([])
  })
})
