// The editor's backend: fan-control's files and fan-control itself.

import { invoke } from '@tauri-apps/api/core'
import type { ApplyOutcome, BackendError, Config, Environment, HardwareList, InstallState, LoadedConfig } from './types'

export function isBackendError(e: unknown): e is BackendError {
  return typeof e === 'object' && e !== null && 'kind' in e && 'message' in e
}

export function errorMessage(e: unknown): string {
  if (isBackendError(e)) return e.message
  if (e instanceof Error) return e.message
  return String(e)
}

export const api = {
  environment: (refresh = false) => invoke<Environment>('get_environment', { refresh }),
  installState: (installId: string) => invoke<InstallState>('get_install_state', { installId }),
  readConfig: (installId: string, name: string) => invoke<LoadedConfig>('read_config', { installId, name }),
  saveConfig: (installId: string, name: string, config: Config, revision: string | null, overwrite = false) =>
    invoke<string>('save_config', { installId, name, config, revision, overwrite }),
  createConfig: (installId: string, name: string, config: Config) =>
    invoke<string>('create_config', { installId, name, config }),
  deleteConfig: (installId: string, name: string) => invoke<void>('delete_config', { installId, name }),
  renameConfig: (installId: string, from: string, to: string) => invoke<void>('rename_config', { installId, from, to }),
  applyConfig: (installId: string, name: string, start: boolean) =>
    invoke<ApplyOutcome>('apply_config', { installId, name, start }),
  startFanControl: (installId: string) => invoke<void>('start_fan_control', { installId }),
  refreshHardware: (installId: string) => invoke<HardwareList>('refresh_hardware', { installId }),
  refreshHardwareAtLaunch: (installId: string) => invoke<HardwareList | null>('refresh_hardware_at_launch', { installId }),
  createCacheDir: (installId: string) => invoke<void>('create_cache_dir', { installId }),
  clearCachedConfig: (installId: string) => invoke<void>('clear_cached_config', { installId }),
  openFolder: (installId: string, which: 'config' | 'backups') => invoke<void>('open_folder', { installId, which }),
  openUrl: (url: string) => invoke<void>('open_url', { url }),
}
