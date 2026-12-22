// fan-control, as the studio talks to it: configurations in the studio's
// terms, converted to and from fan-control's files on the way.

import type { Hardware, StudioConfig } from '../studio/config'
import { backend, type ConfigEntry, type Environment, type Folder } from './backend'
import { toFanControl, toStudio } from './convert'
import { toHardware } from './hardware'

export interface FanControlStatus {
  /** The configuration fan-control uses. */
  currentConfig: string | null
  /** fan-control's "Disable all controls": it drives no fan. */
  allControlsDisabled: boolean
  /** fan-control's "Reload config on file change": it follows what is saved here. */
  reloadsConfig: boolean
  configs: ConfigEntry[]
  hardware: Hardware | null
  /** Why the hardware list could not be read, when it could not. */
  hardwareError: string | null
  running: boolean
  cacheDirExists: boolean
  /** fan-control kept unsaved changes from its own window, and loads them in place of the saved file. */
  hasCachedConfig: boolean
}

export interface OpenedConfig {
  config: StudioConfig
  /** Identifies the file's content as read, to detect changes made since. */
  revision: string
}

export const fanControl = {
  environment: (refresh: boolean): Promise<Environment> => backend.environment(refresh),

  async status(): Promise<FanControlStatus> {
    const state = await backend.state()
    return {
      currentConfig: state.settings.currentConfig ?? null,
      allControlsDisabled: state.settings.inactive,
      reloadsConfig: state.settings.reloadConfig,
      configs: state.configs,
      hardware: state.hardware ? toHardware(state.hardware) : null,
      hardwareError: state.hardwareError ?? null,
      running: state.running,
      cacheDirExists: state.cacheDirExists,
      hasCachedConfig: state.hasCachedConfig,
    }
  },

  async readConfig(name: string): Promise<OpenedConfig> {
    const loaded = await backend.readConfig(name)
    return { config: toStudio(loaded.config), revision: loaded.revision }
  },

  /** Saves over `name`, returning the new revision. Unless `overwrite`, a file
   * changed since `revision` was read is not replaced. */
  saveConfig(name: string, config: StudioConfig, revision: string | null, overwrite: boolean): Promise<string> {
    return backend.saveConfig(name, toFanControl(config), revision, overwrite)
  },

  createConfig(name: string, config: StudioConfig): Promise<string> {
    return backend.createConfig(name, toFanControl(config))
  },

  deleteConfig: (name: string): Promise<void> => backend.deleteConfig(name),

  /** Renames a configuration, and fan-control's choice of it with it. */
  renameConfig: (from: string, to: string): Promise<void> => backend.renameConfig(from, to),

  /** Makes `name` the configuration fan-control uses: now if it is running, or
   * else when it starts. */
  useConfig: (name: string): Promise<void> => backend.useConfig(name),

  start: (): Promise<void> => backend.start(),

  /** Has fan-control list the hardware again. */
  async readHardware(): Promise<Hardware> {
    return toHardware(await backend.refreshHardware())
  },

  /** Has fan-control list the hardware as the window opens. Nothing when that
   * would need an administrator prompt the person already declined. */
  async readHardwareAtLaunch(): Promise<Hardware | null> {
    const list = await backend.refreshHardwareAtLaunch()
    return list ? toHardware(list) : null
  },

  createCacheDir: (): Promise<void> => backend.createCacheDir(),
  clearCachedConfig: (): Promise<void> => backend.clearCachedConfig(),
  openFolder: (folder: Folder): Promise<void> => backend.openFolder(folder),
  openUrl: (url: string): Promise<void> => backend.openUrl(url),
}
