// The commands the studio's backend offers: fan-control's files, fan-control
// itself, and opening folders and web pages.

import { invoke } from '@tauri-apps/api/core'
import type { Config, HardwareList } from './schema'

export type InstallKind = 'windows' | 'native' | 'flatpak'

export interface Installation {
  kind: InstallKind
  cacheDir: string
}

export interface Environment {
  os: string
  appVersion: string
  installation: Installation | null
}

export interface ConfigEntry {
  name: string
  /** Why the file does not open, when it does not. */
  error?: string | null
}

export interface FanControlState {
  settings: { currentConfig?: string | null; inactive: boolean }
  configs: ConfigEntry[]
  hardware?: HardwareList | null
  hardwareError?: string | null
  running: boolean
  cacheDirExists: boolean
  hasCachedConfig: boolean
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

export type Folder = 'config' | 'backups'

export type ErrorKind = 'message' | 'io' | 'parse' | 'conflict' | 'alreadyExists' | 'elevationCancelled'

export interface BackendError {
  kind: ErrorKind
  message: string
}

export function isBackendError(error: unknown): error is BackendError {
  return typeof error === 'object' && error !== null && 'kind' in error && 'message' in error
}

export function errorMessage(error: unknown): string {
  if (isBackendError(error)) return error.message
  if (error instanceof Error) return error.message
  return String(error)
}

export const backend = {
  environment: (refresh: boolean) => invoke<Environment>('get_environment', { refresh }),
  state: () => invoke<FanControlState>('get_fan_control_state'),
  readConfig: (name: string) => invoke<LoadedConfig>('read_config', { name }),
  saveConfig: (name: string, config: Config, revision: string | null, overwrite: boolean) =>
    invoke<string>('save_config', { name, config, revision, overwrite }),
  createConfig: (name: string, config: Config) => invoke<string>('create_config', { name, config }),
  deleteConfig: (name: string) => invoke<void>('delete_config', { name }),
  renameConfig: (from: string, to: string) => invoke<void>('rename_config', { from, to }),
  applyConfig: (name: string, start: boolean) => invoke<ApplyOutcome>('apply_config', { name, start }),
  start: () => invoke<void>('start_fan_control'),
  refreshHardware: () => invoke<HardwareList>('refresh_hardware'),
  refreshHardwareAtLaunch: () => invoke<HardwareList | null>('refresh_hardware_at_launch'),
  createCacheDir: () => invoke<void>('create_cache_dir'),
  clearCachedConfig: () => invoke<void>('clear_cached_config'),
  openFolder: (folder: Folder) => invoke<void>('open_folder', { folder }),
  openUrl: (url: string) => invoke<void>('open_url', { url }),
}
