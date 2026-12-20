// fan-control's configuration file, as fan-control 26.01 spells it. Keys the
// studio does not know ride along on the objects as extra properties.

export interface Coord {
  temp: number
  percent: number
}

/** A fan output (a PWM header or a GPU fan) and the behavior driving it. */
export interface Control {
  name: string
  id?: string
  input?: string
  active: boolean
}

/** A fan speed sensor. */
export interface Fan {
  name: string
  id?: string
}

/** A temperature sensor. */
export interface Temp {
  name: string
  id?: string
}

export type CustomTempKind = 'Average' | 'Min' | 'Max'

/** The average, minimum or maximum of several temperatures. */
export interface CustomTemp {
  name: string
  kind: CustomTempKind
  inputs: string[]
}

/** A curve through any number of points. */
export interface Graph {
  name: string
  coord: Coord[]
  input?: string
}

/** A fixed speed. */
export interface Flat {
  name: string
  value: number
}

/** A straight line between two points, flat outside them. */
export interface Linear {
  name: string
  minTemp: number
  minSpeed: number
  maxTemp: number
  maxSpeed: number
  input?: string
}

/** Two speeds with hysteresis between two temperatures. */
export interface Target {
  name: string
  idleTemp: number
  idleSpeed: number
  loadTemp: number
  loadSpeed: number
  input?: string
}

export interface Config {
  Control: Control[]
  Fan: Fan[]
  Temp: Temp[]
  CustomTemp: CustomTemp[]
  Graph: Graph[]
  Flat: Flat[]
  Linear: Linear[]
  Target: Target[]
}

export type Kind = keyof Config

export const KINDS: Kind[] = ['Control', 'Fan', 'Temp', 'CustomTemp', 'Graph', 'Flat', 'Linear', 'Target']

/** The hardware list fan-control writes with `--write-hardware`. */
export interface HardwareList {
  Control: HardwareItem[]
  Fan: HardwareItem[]
  Temp: HardwareItem[]
}

export interface HardwareItem {
  name: string
  id: string
}
