// fan-control's configuration file to the studio's configuration, and back.
// Keys the studio does not know are kept in `unknownKeys` and written back,
// so a round trip changes nothing.

import type {
  Combine,
  CombinedTemperature,
  Fan,
  FixedCurve,
  LineCurve,
  PointsCurve,
  SensorTemperature,
  SpeedSensor,
  StudioConfig,
  TwoSpeedCurve,
  UnknownKeys,
} from '../studio/config'
import type * as file from './schema'

export function toStudio(config: Partial<file.Config>): StudioConfig {
  const {
    Control = [],
    Fan = [],
    Temp = [],
    CustomTemp = [],
    Graph = [],
    Flat = [],
    Linear = [],
    Target = [],
    ...unknownKeys
  } = config
  const studioConfig: StudioConfig = {
    fans: Control.map(toFan),
    curves: [...Graph.map(toPointsCurve), ...Linear.map(toLineCurve), ...Target.map(toTwoSpeedCurve), ...Flat.map(toFixedCurve)],
    temperatures: [...Temp.map(toSensorTemperature), ...CustomTemp.map(toCombinedTemperature)],
    speedSensors: Fan.map(toSpeedSensor),
  }
  return withUnknownKeys(studioConfig, unknownKeys)
}

export function toFanControl(config: StudioConfig): file.Config {
  const { curves, temperatures } = config
  return {
    ...config.unknownKeys,
    Control: config.fans.map(toControl),
    Fan: config.speedSensors.map(toFanSensor),
    Temp: temperatures.flatMap((temperature) => (temperature.type === 'sensor' ? [toTemp(temperature)] : [])),
    CustomTemp: temperatures.flatMap((temperature) => (temperature.type === 'combined' ? [toCustomTemp(temperature)] : [])),
    Graph: curves.flatMap((curve) => (curve.shape === 'points' ? [toGraph(curve)] : [])),
    Flat: curves.flatMap((curve) => (curve.shape === 'fixed' ? [toFlat(curve)] : [])),
    Linear: curves.flatMap((curve) => (curve.shape === 'line' ? [toLinear(curve)] : [])),
    Target: curves.flatMap((curve) => (curve.shape === 'twoSpeed' ? [toTarget(curve)] : [])),
  }
}

const COMBINE_KINDS: Record<Combine, file.CustomTempKind> = {
  hottest: 'Max',
  average: 'Average',
  coolest: 'Min',
}

function toFan({ name, id, input, active, ...unknownKeys }: file.Control): Fan {
  return withUnknownKeys(compact({ name, output: id, curve: input, driven: active }), unknownKeys)
}

function toControl({ name, output, curve, driven, unknownKeys }: Fan): file.Control {
  return { ...unknownKeys, ...compact({ name, id: output, input: curve, active: driven }) }
}

function toSpeedSensor({ name, id, ...unknownKeys }: file.Fan): SpeedSensor {
  return withUnknownKeys(compact({ name, sensor: id }), unknownKeys)
}

function toFanSensor({ name, sensor, unknownKeys }: SpeedSensor): file.Fan {
  return { ...unknownKeys, ...compact({ name, id: sensor }) }
}

function toSensorTemperature({ name, id, ...unknownKeys }: file.Temp): SensorTemperature {
  return withUnknownKeys(compact({ type: 'sensor' as const, name, sensor: id }), unknownKeys)
}

function toTemp({ name, sensor, unknownKeys }: SensorTemperature): file.Temp {
  return { ...unknownKeys, ...compact({ name, id: sensor }) }
}

function toCombinedTemperature({ name, kind, inputs = [], ...unknownKeys }: file.CustomTemp): CombinedTemperature {
  const combine = (Object.keys(COMBINE_KINDS) as Combine[]).find((key) => COMBINE_KINDS[key] === kind) ?? 'hottest'
  return withUnknownKeys({ type: 'combined', name, combine, of: inputs }, unknownKeys)
}

function toCustomTemp({ name, combine, of, unknownKeys }: CombinedTemperature): file.CustomTemp {
  return { ...unknownKeys, name, kind: COMBINE_KINDS[combine], inputs: of }
}

function toPointsCurve({ name, coord = [], input, ...unknownKeys }: file.Graph): PointsCurve {
  const points = coord.map(({ temp, percent }) => ({ temp, speed: percent }))
  return withUnknownKeys(compact({ shape: 'points' as const, name, temperature: input, points }), unknownKeys)
}

function toGraph({ name, points, temperature, unknownKeys }: PointsCurve): file.Graph {
  const coord = points.map(({ temp, speed }) => ({ temp, percent: speed }))
  return { ...unknownKeys, ...compact({ name, coord, input: temperature }) }
}

function toLineCurve({ name, minTemp, minSpeed, maxTemp, maxSpeed, input, ...unknownKeys }: file.Linear): LineCurve {
  const start = { temp: minTemp, speed: minSpeed }
  const end = { temp: maxTemp, speed: maxSpeed }
  return withUnknownKeys(compact({ shape: 'line' as const, name, temperature: input, start, end }), unknownKeys)
}

function toLinear({ name, temperature, start, end, unknownKeys }: LineCurve): file.Linear {
  const ends = { minTemp: start.temp, minSpeed: start.speed, maxTemp: end.temp, maxSpeed: end.speed }
  return { ...unknownKeys, ...compact({ name, ...ends, input: temperature }) }
}

function toTwoSpeedCurve({ name, idleTemp, idleSpeed, loadTemp, loadSpeed, input, ...unknownKeys }: file.Target): TwoSpeedCurve {
  const idle = { temp: idleTemp, speed: idleSpeed }
  const load = { temp: loadTemp, speed: loadSpeed }
  return withUnknownKeys(compact({ shape: 'twoSpeed' as const, name, temperature: input, idle, load }), unknownKeys)
}

function toTarget({ name, temperature, idle, load, unknownKeys }: TwoSpeedCurve): file.Target {
  const speeds = { idleTemp: idle.temp, idleSpeed: idle.speed, loadTemp: load.temp, loadSpeed: load.speed }
  return { ...unknownKeys, ...compact({ name, ...speeds, input: temperature }) }
}

function toFixedCurve({ name, value, ...unknownKeys }: file.Flat): FixedCurve {
  return withUnknownKeys({ shape: 'fixed', name, speed: value }, unknownKeys)
}

function toFlat({ name, speed, unknownKeys }: FixedCurve): file.Flat {
  return { ...unknownKeys, name, value: speed }
}

function withUnknownKeys<T extends object>(item: T, unknownKeys: UnknownKeys): T & { unknownKeys?: UnknownKeys } {
  return Object.keys(unknownKeys).length > 0 ? { ...item, unknownKeys } : item
}

/** `object` without its undefined values, so an absent key stays absent. */
function compact<T extends object>(object: T): T {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined)) as T
}
