// The editor's state: the fan-control it works with, the configuration open,
// its edits, and saving them.

import { errorMessage, isBackendError, type Environment } from '../fan-control/backend'
import { fanControl, type FanControlStatus } from '../fan-control/client'
import { configNameProblem } from '../fan-control/configNames'
import { findIssues } from '../fan-control/issues'
import { curveColors } from '../preferences/curveColors.svelte'
import { curveOrder } from '../preferences/curveOrder.svelte'
import type { StudioConfig } from './config'
import { dialogs } from './dialogs.svelte'
import { configFromHardware } from './hardware'
import { History } from './history.svelte'
import { toasts } from './toasts.svelte'

/** How long fan-control gets to show up as running after it is started. */
const START_WAIT_MS = 1500

class Studio {
  env = $state<Environment | null>(null)
  status = $state<FanControlStatus | null>(null)

  configName = $state<string | null>(null)
  config = $state<StudioConfig | null>(null)
  revision = $state<string | null>(null)
  savedJson = $state('')
  history = new History()

  /** What the editor is doing, while it does it. */
  busy = $state<string | null>(null)
  loadError = $state<string | null>(null)

  #gestureStart: string | null = null

  installation = $derived(this.env?.installation ?? null)
  hardware = $derived(this.status?.hardware ?? null)
  configs = $derived(this.status?.configs ?? [])
  dirty = $derived(this.config !== null && JSON.stringify(this.config) !== this.savedJson)
  issues = $derived(this.config ? findIssues(this.config, this.hardware) : [])
  errors = $derived(this.issues.filter((issue) => issue.severity === 'error'))
  /** The configuration fan-control uses. */
  activeConfig = $derived(this.status?.currentConfig ?? null)
  running = $derived(this.status?.running ?? false)
  isActive = $derived(this.configName !== null && this.configName === this.activeConfig)

  // Loading

  async init() {
    try {
      this.env = await fanControl.environment(false)
      if (!this.installation) return
      await this.loadStatus()
      void this.readHardwareAtLaunch()
    } catch (error) {
      this.loadError = errorMessage(error)
    }
  }

  /** Has fan-control list the hardware as the window opens: the list it wrote
   * last may be older than the computer's hardware. */
  private async readHardwareAtLaunch() {
    await this.run('Asking fan-control for the hardware list', async () => {
      const hardware = await fanControl.readHardwareAtLaunch()
      if (hardware && this.status) this.status.hardware = hardware
    })
  }

  /** Looks for fan-control again, as after installing it. */
  async redetect() {
    await this.run('Looking for fan-control', async () => {
      this.env = await fanControl.environment(true)
      if (this.installation) await this.loadStatus()
    })
  }

  /** Reads what fan-control has, and opens a configuration: the one open, or
   * else the one fan-control uses, or else the first. */
  async loadStatus() {
    this.status = await fanControl.status()
    const readable = this.status.configs.filter((entry) => !entry.error).map((entry) => entry.name)
    const candidates = [this.configName, this.status.currentConfig, readable[0]]
    const pick = candidates.find((name) => name && readable.includes(name))
    if (pick) await this.openConfig(pick)
    else this.closeConfig()
  }

  /** Reads what fan-control has, without touching the configuration open. */
  async refreshStatus() {
    this.status = await fanControl.status()
  }

  async openConfig(name: string) {
    const opened = await fanControl.readConfig(name)
    this.config = opened.config
    this.configName = name
    this.revision = opened.revision
    this.savedJson = JSON.stringify(this.config)
    this.history.clear()
  }

  closeConfig() {
    this.config = null
    this.configName = null
    this.revision = null
    this.savedJson = ''
    this.history.clear()
  }

  async switchConfig(name: string) {
    if (name === this.configName || !(await this.settleUnsaved())) return
    await this.run('Opening', () => this.openConfig(name))
  }

  // Editing, with undo

  /** Changes the configuration as one step of history. */
  edit(change: (config: StudioConfig) => void) {
    if (!this.config) return
    const before = JSON.stringify(this.config)
    change(this.config)
    if (JSON.stringify(this.config) !== before) this.history.record(before)
  }

  /** Starts a change made of many small ones, as a drag is. */
  beginGesture() {
    if (this.config) this.#gestureStart = JSON.stringify(this.config)
  }

  endGesture() {
    const start = this.#gestureStart
    this.#gestureStart = null
    if (start !== null && this.config && JSON.stringify(this.config) !== start) this.history.record(start)
  }

  undo() {
    if (!this.config) return
    const previous = this.history.undo(JSON.stringify(this.config))
    if (previous !== null) this.config = JSON.parse(previous)
  }

  redo() {
    if (!this.config) return
    const next = this.history.redo(JSON.stringify(this.config))
    if (next !== null) this.config = JSON.parse(next)
  }

  // Saving

  /** Saves the configuration. A running fan-control that uses it reloads it.
   * Returns whether it is saved. */
  async save(): Promise<boolean> {
    if (!this.config || !this.configName) return false
    if (this.errors.length > 0) {
      toasts.show('error', `fan-control could not load this configuration: ${this.errors[0].message}`)
      return false
    }
    return this.run('Saving', async () => {
      await this.write(false)
      await this.refreshStatus()
    })
  }

  private async write(overwrite: boolean): Promise<void> {
    const name = this.configName!
    const snapshot = JSON.stringify(this.config)
    try {
      this.revision = await fanControl.saveConfig(name, JSON.parse(snapshot), this.revision, overwrite)
      this.savedJson = snapshot
    } catch (error) {
      if (!isBackendError(error) || error.kind !== 'conflict') throw error
      const answer = await dialogs.choose(
        'The file changed',
        `"${name}" was changed outside this editor since you opened it, perhaps in fan-control's own window.`,
        [
          { value: 'cancel', label: 'Cancel', tone: 'plain' },
          { value: 'reload', label: 'Discard my changes', tone: 'plain' },
          { value: 'overwrite', label: 'Replace it with mine', tone: 'danger' },
        ],
      )
      if (answer === 'overwrite') return this.write(true)
      if (answer === 'reload') await this.openConfig(name)
      throw new Handled()
    }
  }

  /** Saves if needed, and makes fan-control use this configuration. */
  async useConfig(): Promise<void> {
    if (!this.configName) return
    if (this.dirty && !(await this.save())) return
    if (this.isActive) return
    const name = this.configName
    await this.run('Changing the configuration', async () => {
      await fanControl.useConfig(name)
      await this.refreshStatus()
      if (this.running) {
        if (this.status?.reloadsConfig) toasts.show('success', `fan-control now uses "${name}".`)
        return
      }
      const startNow = { label: 'Start it now', run: () => void this.startFanControl() }
      toasts.show('info', `fan-control will use "${name}" when it starts.`, startNow)
    })
  }

  async startFanControl() {
    await this.run('Starting fan-control', async () => {
      await fanControl.start()
      await new Promise((resolve) => setTimeout(resolve, START_WAIT_MS))
      await this.refreshStatus()
    })
  }

  async readHardware() {
    await this.run('Asking fan-control for the hardware list', async () => {
      const hardware = await fanControl.readHardware()
      if (this.status) this.status.hardware = hardware
      const outputs = hardware.outputs.length
      const sensors = hardware.temperatureSensors.length
      toasts.show('success', `fan-control lists ${outputs} fan outputs and ${sensors} temperature sensors.`)
    })
  }

  // Managing configurations

  async newConfig() {
    if (!(await this.settleUnsaved())) return
    const name = await dialogs.prompt({
      title: 'New configuration',
      message: 'It starts with every fan output fan-control lists, each left alone until you give it a curve.',
      label: 'Name',
      confirmLabel: 'Create',
      validate: (value) => configNameProblem(value, this.configNames()),
    })
    if (!name) return
    await this.run('Creating', async () => {
      await fanControl.createConfig(name, configFromHardware(this.hardware))
      await this.refreshStatus()
      await this.openConfig(name)
    })
  }

  async duplicateConfig() {
    if (!this.config || !this.configName) return
    const from = this.configName
    const name = await dialogs.prompt({
      title: 'Duplicate configuration',
      message: this.dirty ? 'The copy includes your unsaved changes.' : undefined,
      label: 'Name of the copy',
      initial: `${from} copy`,
      confirmLabel: 'Duplicate',
      validate: (value) => configNameProblem(value, this.configNames()),
    })
    if (!name) return
    const copy: StudioConfig = JSON.parse(JSON.stringify(this.config))
    await this.run('Duplicating', async () => {
      await fanControl.createConfig(name, copy)
      curveColors.copyConfig(from, name)
      curveOrder.copyConfig(from, name)
      await this.refreshStatus()
      await this.openConfig(name)
    })
  }

  async renameConfig() {
    if (!this.configName) return
    const from = this.configName
    const name = await dialogs.prompt({
      title: 'Rename configuration',
      message: from === this.activeConfig ? 'fan-control uses this configuration; it will keep using it under the new name.' : undefined,
      label: 'Name',
      initial: from,
      confirmLabel: 'Rename',
      validate: (value) => {
        if (value === from) return 'That is its name already.'
        return configNameProblem(value, this.configNames().filter((other) => other !== from))
      },
    })
    if (!name) return
    await this.run('Renaming', async () => {
      await fanControl.renameConfig(from, name)
      curveColors.moveConfig(from, name)
      curveOrder.moveConfig(from, name)
      this.configName = name
      await this.refreshStatus()
    })
  }

  async deleteConfig() {
    if (!this.configName) return
    const name = this.configName
    const inUse = name === this.activeConfig ? ' fan-control uses it: it will start with no configuration next time.' : ''
    const message = `Delete "${name}"? A copy is kept in the editor's backups.${inUse}`
    if (!(await dialogs.confirm('Delete configuration', message, 'Delete', true))) return
    await this.run('Deleting', async () => {
      await fanControl.deleteConfig(name)
      curveColors.dropConfig(name)
      curveOrder.dropConfig(name)
      this.closeConfig()
      await this.loadStatus()
    })
  }

  /** Before leaving the configuration: save, discard, or stay. Returns whether to go on. */
  async settleUnsaved(): Promise<boolean> {
    if (!this.dirty) return true
    const answer = await dialogs.choose('Unsaved changes', `Save the changes to "${this.configName}"?`, [
      { value: 'cancel', label: 'Cancel', tone: 'plain' },
      { value: 'discard', label: "Don't save", tone: 'plain' },
      { value: 'save', label: 'Save', tone: 'primary' },
    ])
    if (answer === 'save') return this.save()
    if (answer === 'discard') {
      this.savedJson = JSON.stringify(this.config)
      return true
    }
    return false
  }

  // Housekeeping

  async createCacheDir() {
    await this.run('Creating the folder', async () => {
      await fanControl.createCacheDir()
      await this.refreshStatus()
    })
  }

  async clearCachedConfig() {
    await this.run('Removing the cached copy', async () => {
      await fanControl.clearCachedConfig()
      await this.refreshStatus()
    })
  }

  openFolder(folder: 'config' | 'backups') {
    fanControl.openFolder(folder).catch((error) => toasts.show('error', errorMessage(error)))
  }

  /** Runs an action with a busy label, reporting its failure. Returns whether it succeeded. */
  async run(label: string, action: () => Promise<void>): Promise<boolean> {
    this.busy = label
    try {
      await action()
      return true
    } catch (error) {
      if (error instanceof Handled) return false
      if (isBackendError(error) && error.kind === 'elevationCancelled')
        toasts.show('info', 'Cancelled: administrator permission was not given.')
      else toasts.show('error', errorMessage(error))
      return false
    } finally {
      this.busy = null
    }
  }

  private configNames(): string[] {
    return this.configs.map((entry) => entry.name)
  }
}

/** A failure already dealt with, that needs no message. */
class Handled extends Error {}

export const studio = new Studio()
