// What fan-control would do with a configuration that it would not do as
// written: refuse to load it, quietly change a value, or ignore a link.
//
// Errors stop a save, because fan-control would not load the file at all and
// would start with no configuration. Warnings are saved as written, and say
// what fan-control will make of them.

import { allItems, type Hardware, type ItemRef, type Point, type StudioConfig } from '../studio/config'
import { itemLabel } from '../studio/labels'
import { linksOf } from '../studio/names'
import { mayFollow, resolve } from './links'

export interface Issue {
  severity: 'error' | 'warning'
  message: string
  /** The item it is about. */
  item: ItemRef
}

/** The largest value fan-control reads into a temperature or a speed. */
const BYTE_MAX = 255
/** The largest value fan-control reads into a fixed speed. */
const FIXED_SPEED_MAX = 65535

export function findIssues(config: StudioConfig, hardware: Hardware | null): Issue[] {
  const issues: Issue[] = []
  const add = (severity: Issue['severity'], message: string, item: ItemRef) => issues.push({ severity, message, item })

  checkNames(config, add)
  checkLinks(config, add)
  checkHardware(config, hardware, add)
  checkValues(config, add)
  return issues
}

export function issuesFor(issues: Issue[], ref: ItemRef): Issue[] {
  return issues.filter((issue) => issue.item.list === ref.list && issue.item.index === ref.index)
}

type Add = (severity: Issue['severity'], message: string, item: ItemRef) => void

/** Names are one namespace across every item. */
function checkNames(config: StudioConfig, add: Add) {
  const seen = new Set<string>()
  for (const { ref, item } of allItems(config)) {
    if (!item.name.trim()) {
      add('error', `A ${itemLabel(config, ref).toLowerCase()} has no name.`, ref)
    } else if (seen.has(item.name)) {
      const message = `"${item.name}" is the name of two items. fan-control would rename one, and links to it could reach the wrong one.`
      add('error', message, ref)
    } else {
      seen.add(item.name)
    }
  }
}

function checkLinks(config: StudioConfig, add: Add) {
  for (const { ref, item } of allItems(config)) {
    const [does, can] = ref.list === 'fans' ? ['uses', 'use'] : ['follows', 'follow']
    for (const name of linksOf(config, ref)) {
      const reached = resolve(config, name)
      if (!reached) {
        add('warning', `"${item.name}" ${does} "${name}", which does not exist. fan-control will ignore the link.`, ref)
      } else if (!mayFollow(config, ref, reached)) {
        const what = itemLabel(config, reached).toLowerCase()
        add('warning', `"${item.name}" cannot ${can} "${name}" (a ${what}). fan-control will ignore the link.`, ref)
      }
    }
  }
}

function checkHardware(config: StudioConfig, hardware: Hardware | null, add: Add) {
  const outputs = new Set(hardware?.outputs.map((part) => part.id))
  const temperatureSensors = new Set(hardware?.temperatureSensors.map((part) => part.id))
  const speedSensors = new Set(hardware?.speedSensors.map((part) => part.id))

  config.fans.forEach((fan, index) => {
    const ref: ItemRef = { list: 'fans', index }
    if (!fan.output) add('warning', `"${fan.name}" is not connected to a fan output.`, ref)
    else if (hardware && !outputs.has(fan.output))
      add('warning', `"${fan.name}" uses a fan output this computer does not have (${fan.output}).`, ref)
  })
  config.temperatures.forEach((temperature, index) => {
    if (temperature.type !== 'sensor') return
    const ref: ItemRef = { list: 'temperatures', index }
    if (!temperature.sensor) add('warning', `"${temperature.name}" is not connected to a sensor.`, ref)
    else if (hardware && !temperatureSensors.has(temperature.sensor))
      add('warning', `"${temperature.name}" uses a sensor this computer does not have (${temperature.sensor}).`, ref)
  })
  config.speedSensors.forEach((sensor, index) => {
    if (sensor.sensor && hardware && !speedSensors.has(sensor.sensor))
      add('warning', `"${sensor.name}" uses a speed sensor this computer does not have (${sensor.sensor}).`, { list: 'speedSensors', index })
  })
}

function checkValues(config: StudioConfig, add: Add) {
  config.temperatures.forEach((temperature, index) => {
    if (temperature.type === 'combined' && temperature.of.length === 0)
      add('warning', `"${temperature.name}" combines no temperatures, so it has no value.`, { list: 'temperatures', index })
  })

  config.curves.forEach((curve, index) => {
    const ref: ItemRef = { list: 'curves', index }
    const name = curve.name
    if (curve.shape !== 'fixed' && !curve.temperature) add('warning', `"${name}" follows no temperature, so it has no effect.`, ref)

    switch (curve.shape) {
      case 'points':
        return checkPoints(name, curve.points, ref, add)
      case 'line':
        return checkLine(name, curve.start, curve.end, ref, add)
      case 'twoSpeed':
        return checkTwoSpeed(name, curve.idle, curve.load, ref, add)
      case 'fixed':
        return checkFixed(name, curve.speed, ref, add)
    }
  })
}

function checkPoints(name: string, points: Point[], ref: ItemRef, add: Add) {
  if (points.length === 0) add('warning', `"${name}" has no points, so fan-control ignores it.`, ref)
  const temps = new Set<number>()
  for (const point of points) {
    if (!isByte(point.temp) || !isByte(point.speed)) {
      add('error', `A point of "${name}" is outside what fan-control accepts (whole numbers from 0 to 255).`, ref)
      return
    }
    if (point.speed > 100) add('warning', `A point of "${name}" is above 100%; fan-control will use 100%.`, ref)
    if (temps.has(point.temp)) add('warning', `"${name}" has two points at ${point.temp} °C; fan-control keeps one.`, ref)
    temps.add(point.temp)
  }
}

function checkLine(name: string, start: Point, end: Point, ref: ItemRef, add: Add) {
  const values = [start.temp, start.speed, end.temp, end.speed]
  if (!values.every(isByte)) add('error', `"${name}" has a value fan-control cannot load (whole numbers from 0 to 255).`, ref)
  else if (values.some((value) => value > 100)) add('warning', `"${name}" has a value above 100; fan-control resets it.`, ref)
  else if (end.temp < start.temp) add('warning', `"${name}" ends at a lower temperature than it starts; fan-control resets both.`, ref)
  else if (end.speed < start.speed) add('warning', `"${name}" ends at a lower speed than it starts; fan-control resets both.`, ref)
}

function checkTwoSpeed(name: string, idle: Point, load: Point, ref: ItemRef, add: Add) {
  const values = [idle.temp, idle.speed, load.temp, load.speed]
  const keepsSwitching = idle.temp >= load.temp
  if (!values.every(isByte)) add('error', `"${name}" has a value fan-control cannot load (whole numbers from 0 to 255).`, ref)
  else if (values.some((value) => value > 100)) add('warning', `"${name}" has a value above 100; fan-control resets it.`, ref)
  else if (keepsSwitching)
    add('warning', `"${name}" goes back to idle speed at or above the temperature that leaves it, so it will keep switching.`, ref)
}

function checkFixed(name: string, speed: number, ref: ItemRef, add: Add) {
  if (!Number.isInteger(speed) || speed < 0 || speed > FIXED_SPEED_MAX) add('error', `"${name}" has a speed fan-control cannot load.`, ref)
  else if (speed > 100) add('warning', `"${name}" is above 100%; fan-control will use 50%.`, ref)
}

function isByte(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= BYTE_MAX
}
