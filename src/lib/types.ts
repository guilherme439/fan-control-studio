// fan-control's configuration, as its files spell it (fan-control 26.01).
//
// These are fan-control's own item types and key names, nothing added: the
// interface edits exactly what fan-control reads. Keys this editor does not
// know ride along on the objects untouched and are written back as they were.

export interface Coord {
  temp: number
  percent: number
}

/** A fan output (a PWM header, a GPU fan) and the behavior driving it. */
export interface Control {
  name: string
  id?: string
  input?: string
  active: boolean
}

/** A fan speed sensor: shown by fan-control, used by nothing. */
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

/** The average, minimum or maximum of several temperature sensors. */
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

export type NodeKind = keyof Config

export const NODE_KINDS: NodeKind[] = ['Control', 'Fan', 'Temp', 'CustomTemp', 'Graph', 'Flat', 'Linear', 'Target']

/** fan-control's "behaviors": what a fan output can follow. */
export type BehaviorKind = 'Graph' | 'Linear' | 'Target' | 'Flat'
export const BEHAVIOR_KINDS: BehaviorKind[] = ['Graph', 'Linear', 'Target', 'Flat']

/** What can feed a temperature into a behavior. */
export type SourceKind = 'Temp' | 'CustomTemp'

export type Behavior = Graph | Linear | Target | Flat

// The hardware fan-control lists with --write-hardware.

export interface HardwareItem {
  name: string
  id: string
}

export interface HardwareList {
  Control: HardwareItem[]
  Fan: HardwareItem[]
  Temp: HardwareItem[]
  /** When fan-control wrote the list, in ms since the epoch. */
  written?: number | null
}

// What the editor's backend reports.

export type InstallKind = 'windows' | 'native' | 'flatpak'

export interface Installation {
  id: string
  kind: InstallKind
  label: string
  launch?: string[] | null
  configDir: string
  cacheDir: string
  version?: string | null
  hasSettings: boolean
}

export interface Environment {
  os: string
  elevated: boolean
  appVersion: string
  testedVersion: string
  installations: Installation[]
}

export interface Settings {
  exists: boolean
  currentConfig?: string | null
  inactive: boolean
  updateDelay?: number | null
}

export interface ConfigEntry {
  name: string
  error?: string | null
  modified?: number | null
}

export interface RunningInstance {
  pid: number
  cmd: string[]
  exe?: string | null
  service?: { name: string; user: boolean } | null
}

export interface InstallState {
  settings: Settings
  configs: ConfigEntry[]
  hardware?: HardwareList | null
  hardwareError?: string | null
  running: RunningInstance[]
  cacheDirExists: boolean
  hasCachedConfig: boolean
  versionTested?: boolean | null
}

export interface LoadedConfig {
  name: string
  config: Config
  revision: string
}

export interface ApplyOutcome {
  wasRunning: boolean
  started: boolean
}

export type ErrorKind = 'message' | 'io' | 'parse' | 'conflict' | 'alreadyExists' | 'elevationCancelled'

export interface BackendError {
  kind: ErrorKind
  message: string
}
