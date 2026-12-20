// A configuration as the studio edits it: fans, the curves that set their
// speeds, and the temperatures the curves follow. Items link to each other by
// name, and names are unique across the whole configuration.

export interface StudioConfig {
  fans: Fan[]
  curves: Curve[]
  temperatures: Temperature[]
  /** Fan speed readings, listed for fan-control's own window to show. */
  speedSensors: SpeedSensor[]
  unknownKeys?: UnknownKeys
}

/** Keys of fan-control's file that the studio does not know, written back as they were read. */
export type UnknownKeys = Record<string, unknown>

export interface Fan {
  name: string
  /** The id of the hardware fan output it drives. */
  output?: string
  /** The name of the curve that sets its speed. */
  curve?: string
  /** Whether fan-control drives it. When it does not, the motherboard does. */
  driven: boolean
  unknownKeys?: UnknownKeys
}

export interface Point {
  temp: number
  speed: number
}

export type Curve = PointsCurve | LineCurve | TwoSpeedCurve | FixedCurve
export type CurveShape = Curve['shape']
/** A curve whose speed depends on a temperature. */
export type FollowingCurve = PointsCurve | LineCurve | TwoSpeedCurve

/** Any number of points joined by straight lines, flat beyond the first and the last. */
export interface PointsCurve {
  shape: 'points'
  name: string
  temperature?: string
  points: Point[]
  unknownKeys?: UnknownKeys
}

/** A straight line between two points, flat beyond them. */
export interface LineCurve {
  shape: 'line'
  name: string
  temperature?: string
  start: Point
  end: Point
  unknownKeys?: UnknownKeys
}

/** The idle speed until the load temperature, then the load speed until the
 * temperature falls back to the idle temperature. */
export interface TwoSpeedCurve {
  shape: 'twoSpeed'
  name: string
  temperature?: string
  idle: Point
  load: Point
  unknownKeys?: UnknownKeys
}

/** One speed, whatever the temperature. */
export interface FixedCurve {
  shape: 'fixed'
  name: string
  speed: number
  unknownKeys?: UnknownKeys
}

export type Temperature = SensorTemperature | CombinedTemperature

/** One sensor's reading. */
export interface SensorTemperature {
  type: 'sensor'
  name: string
  /** The id of the hardware sensor it reads. */
  sensor?: string
  unknownKeys?: UnknownKeys
}

export type Combine = 'hottest' | 'average' | 'coolest'

/** The hottest, average or coolest of several temperatures. */
export interface CombinedTemperature {
  type: 'combined'
  name: string
  combine: Combine
  /** The names of the temperatures it combines. */
  of: string[]
  unknownKeys?: UnknownKeys
}

export interface SpeedSensor {
  name: string
  /** The id of the hardware sensor it reads. */
  sensor?: string
  unknownKeys?: UnknownKeys
}

export type ItemList = 'fans' | 'curves' | 'temperatures' | 'speedSensors'

/** Where an item sits in the configuration. */
export interface ItemRef {
  list: ItemList
  index: number
}

/** What the computer has, as fan-control lists it. */
export interface Hardware {
  outputs: HardwarePart[]
  speedSensors: HardwarePart[]
  temperatureSensors: HardwarePart[]
}

export type DeviceKind = 'motherboard' | 'cpu' | 'gpu' | 'other'

export interface HardwarePart {
  id: string
  /** Its full name, the device's included. */
  name: string
  /** Its own name, without the device's. */
  shortName: string
  /** The device it belongs to, in words. */
  device: string
  deviceKind: DeviceKind
  /** A reading that never changes, such as a memory module's limits: no use to a fan. */
  constant: boolean
}

export function emptyConfig(): StudioConfig {
  return { fans: [], curves: [], temperatures: [], speedSensors: [] }
}

export function isFollowing(curve: Curve): curve is FollowingCurve {
  return curve.shape !== 'fixed'
}

export type Item = Fan | Curve | Temperature | SpeedSensor

export const ITEM_LISTS: ItemList[] = ['fans', 'curves', 'temperatures', 'speedSensors']

export function itemAt(config: StudioConfig, ref: ItemRef): Item {
  return config[ref.list][ref.index]
}

/** Every item in the configuration, with where it sits. */
export function allItems(config: StudioConfig): { ref: ItemRef; item: Item }[] {
  return ITEM_LISTS.flatMap((list) => config[list].map((item, index) => ({ ref: { list, index }, item })))
}

export function sameRef(a: ItemRef, b: ItemRef): boolean {
  return a.list === b.list && a.index === b.index
}
