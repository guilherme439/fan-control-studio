// The editor's state: which fan-control, which configuration, its edits.

import { api, errorMessage, isBackendError } from './api'
import { configKey, curveColors } from './curveColors.svelte'
import { curveOrder } from './curveOrder.svelte'
import { dialogs } from './dialogs.svelte'
import { completeConfig, configFromHardware } from './model'
import type { Config, Environment, InstallState } from './types'
import { validate } from './validate'

export interface Toast {
  id: number
  tone: 'info' | 'success' | 'error'
  message: string
  action?: { label: string; run: () => void }
}

const HISTORY_LIMIT = 200
const LAST_INSTALL_KEY = 'fan-control-studio.installation'

/** A configuration name fan-control can use as a file name. */
export function configNameProblem(name: string, taken: string[]): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Give it a name.'
  if (trimmed !== name || name.endsWith('.')) return 'No spaces at the ends, and no dot at the end.'
  if (/[/\\:*?"<>|]/.test(name)) return 'Leave out / \\ : * ? " < > |'
  if (/^(settings|hardware)$/i.test(name)) return 'fan-control uses that name for its own file.'
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)) return 'Windows reserves that name.'
  if (name.length > 100) return 'Keep it under 100 characters.'
  if (taken.some((t) => t.toLowerCase() === name.toLowerCase())) return 'There is already a configuration with that name.'
  return null
}

class Studio {
  env = $state<Environment | null>(null)
  installId = $state<string | null>(null)
  info = $state<InstallState | null>(null)

  configName = $state<string | null>(null)
  config = $state<Config | null>(null)
  revision = $state<string | null>(null)
  savedJson = $state('')

  /** What the editor is doing, while it does it. */
  busy = $state<string | null>(null)
  loadError = $state<string | null>(null)
  toasts = $state<Toast[]>([])

  /** The tab shown: fans and curves, or every temperature. */
  view = $state<'curves' | 'temperatures'>('curves')
  /** An item to scroll to and highlight, set by [`reveal`]. */
  revealed = $state<{ type: 'fan' | 'curve' | 'temperature'; name: string } | null>(null)

  past = $state<string[]>([])
  future = $state<string[]>([])
  #gestureStart: string | null = null
  #toastId = 0

  install = $derived(this.env?.installations.find((i) => i.id === this.installId) ?? null)
  hardware = $derived(this.info?.hardware ?? null)
  configs = $derived(this.info?.configs ?? [])
  dirty = $derived(this.config !== null && JSON.stringify(this.config) !== this.savedJson)
  issues = $derived(this.config ? validate(this.config, this.hardware) : [])
  errors = $derived(this.issues.filter((i) => i.severity === 'error'))
  /** The configuration fan-control loads. */
  activeConfig = $derived(this.info?.settings.currentConfig ?? null)
  running = $derived((this.info?.running.length ?? 0) > 0)
  isActive = $derived(this.configName !== null && this.configName === this.activeConfig)
  /** The key the editor's own data for the open configuration is kept under. */
  editorKey = $derived(configKey(this.installId, this.configName))

  // Loading

  async init() {
    try {
      this.env = await api.environment(false)
      const remembered = localStorage.getItem(LAST_INSTALL_KEY)
      const installs = this.env.installations
      this.installId = installs.find((i) => i.id === remembered)?.id ?? installs[0]?.id ?? null
      if (!this.installId) return
      await this.loadInstall()
      void this.refreshHardwareAtLaunch()
    } catch (e) {
      this.loadError = errorMessage(e)
    }
  }

  /** Has fan-control list the hardware once, as the window opens: the list
   * it wrote last may be older than the computer's hardware. */
  private async refreshHardwareAtLaunch() {
    await this.run('Asking fan-control for the hardware list', async () => {
      const list = await api.refreshHardwareAtLaunch(this.installId!)
      if (list && this.info) this.info.hardware = list
    })
  }

  /** Looks for fan-control again, as after installing it. */
  async redetect() {
    await this.run('Looking for fan-control', async () => {
      this.env = await api.environment(true)
      if (!this.install) this.installId = this.env.installations[0]?.id ?? null
      if (this.installId) await this.loadInstall()
    })
  }

  async switchInstall(id: string) {
    if (id === this.installId || !(await this.settleUnsaved())) return
    this.installId = id
    localStorage.setItem(LAST_INSTALL_KEY, id)
    this.configName = null
    await this.run('Loading', () => this.loadInstall())
  }

  async loadInstall() {
    if (!this.installId) return
    this.info = await api.installState(this.installId)
    const names = this.info.configs.filter((c) => !c.error).map((c) => c.name)
    const pick =
      (this.configName && names.includes(this.configName) && this.configName) ||
      (this.info.settings.currentConfig && names.includes(this.info.settings.currentConfig) && this.info.settings.currentConfig) ||
      names[0] ||
      null
    if (pick) await this.openConfig(pick)
    else this.clearConfig()
  }

  /** Reloads what fan-control has (running, configurations, hardware)
   * without touching the configuration being edited. */
  async refreshInfo() {
    if (this.installId) this.info = await api.installState(this.installId)
  }

  async openConfig(name: string) {
    if (!this.installId) return
    const loaded = await api.readConfig(this.installId, name)
    this.config = completeConfig(loaded.config)
    this.configName = name
    this.revision = loaded.revision
    this.savedJson = JSON.stringify(this.config)
    this.past = []
    this.future = []
  }

  clearConfig() {
    this.config = null
    this.configName = null
    this.revision = null
    this.savedJson = ''
    this.past = []
    this.future = []
  }

  async switchConfig(name: string) {
    if (name === this.configName || !(await this.settleUnsaved())) return
    await this.run('Opening', () => this.openConfig(name))
  }

  // Editing, with undo

  /** Changes the configuration as one step of history. */
  edit(change: (config: Config) => void) {
    if (!this.config) return
    const before = JSON.stringify(this.config)
    change(this.config)
    if (JSON.stringify(this.config) !== before) this.record(before)
  }

  /** Starts a change made of many small ones, as a drag is. */
  beginGesture() {
    if (this.config) this.#gestureStart = JSON.stringify(this.config)
  }

  endGesture() {
    const start = this.#gestureStart
    this.#gestureStart = null
    if (start !== null && this.config && JSON.stringify(this.config) !== start) this.record(start)
  }

  private record(before: string) {
    this.past = [...this.past.slice(-(HISTORY_LIMIT - 1)), before]
    this.future = []
  }

  undo() {
    if (!this.config || this.past.length === 0) return
    const previous = this.past[this.past.length - 1]
    this.future = [...this.future, JSON.stringify(this.config)]
    this.past = this.past.slice(0, -1)
    this.config = JSON.parse(previous)
  }

  redo() {
    if (!this.config || this.future.length === 0) return
    const next = this.future[this.future.length - 1]
    this.past = [...this.past, JSON.stringify(this.config)]
    this.future = this.future.slice(0, -1)
    this.config = JSON.parse(next)
  }

  // Saving and applying

  /** Saves the configuration. Returns whether it is saved. */
  async save(): Promise<boolean> {
    if (!this.config || !this.configName || !this.installId) return false
    if (this.errors.length > 0) {
      this.toast('error', `fan-control could not load this configuration: ${this.errors[0].message}`)
      return false
    }
    return this.run('Saving', async () => {
      await this.write(false)
      await this.refreshInfo()
    })
  }

  private async write(overwrite: boolean): Promise<void> {
    const snapshot = JSON.stringify(this.config)
    try {
      this.revision = await api.saveConfig(this.installId!, this.configName!, JSON.parse(snapshot), this.revision, overwrite)
      this.savedJson = snapshot
    } catch (e) {
      if (!isBackendError(e) || e.kind !== 'conflict') throw e
      const answer = await dialogs.choose(
        'The file changed',
        `"${this.configName}" was changed outside this editor since you opened it, perhaps in fan-control's own window.`,
        [
          { value: 'cancel', label: 'Cancel', tone: 'plain' },
          { value: 'reload', label: 'Discard my changes', tone: 'plain' },
          { value: 'overwrite', label: 'Replace it with mine', tone: 'danger' },
        ],
      )
      if (answer === 'overwrite') return this.write(true)
      if (answer === 'reload') {
        await this.openConfig(this.configName!)
        throw new Silent()
      }
      throw new Silent()
    }
  }

  /** Saves if needed, and makes fan-control use this configuration now. */
  async apply(): Promise<void> {
    if (!this.configName || !this.installId) return
    if (this.dirty && !(await this.save())) return
    const name = this.configName
    const wasRunning = this.running
    await this.run(wasRunning ? 'Restarting fan-control' : 'Applying', async () => {
      const outcome = await api.applyConfig(this.installId!, name, false)
      await this.refreshInfo()
      if (outcome.started) this.toast('success', `fan-control restarted with "${name}".`)
      else
        this.toast('info', `fan-control will use "${name}" when it starts.`, {
          label: 'Start it now',
          run: () => void this.startFanControl(),
        })
    })
  }

  async startFanControl() {
    if (!this.installId) return
    await this.run('Starting fan-control', async () => {
      await api.startFanControl(this.installId!)
      // Give it a moment to appear.
      await new Promise((r) => setTimeout(r, 1500))
      await this.refreshInfo()
    })
  }

  async refreshHardware() {
    if (!this.installId) return
    await this.run('Asking fan-control for the hardware list', async () => {
      const list = await api.refreshHardware(this.installId!)
      if (this.info) this.info.hardware = list
      this.toast('success', `fan-control lists ${list.Control.length} fan outputs and ${list.Temp.length} temperature sensors.`)
    })
  }

  // Managing configurations

  async newConfig() {
    if (!this.installId || !(await this.settleUnsaved())) return
    const name = await dialogs.prompt({
      title: 'New configuration',
      message: 'It starts with every fan output fan-control lists, each left alone until you give it a curve.',
      label: 'Name',
      confirmLabel: 'Create',
      validate: (v) => configNameProblem(v, this.configs.map((c) => c.name)),
    })
    if (!name) return
    await this.run('Creating', async () => {
      await api.createConfig(this.installId!, name, configFromHardware(this.hardware))
      await this.refreshInfo()
      await this.openConfig(name)
    })
  }

  async duplicateConfig() {
    if (!this.installId || !this.config || !this.configName) return
    const name = await dialogs.prompt({
      title: 'Duplicate configuration',
      message: this.dirty ? 'The copy includes your unsaved changes.' : undefined,
      label: 'Name of the copy',
      initial: `${this.configName} copy`,
      confirmLabel: 'Duplicate',
      validate: (v) => configNameProblem(v, this.configs.map((c) => c.name)),
    })
    if (!name) return
    const copy = JSON.parse(JSON.stringify(this.config))
    await this.run('Duplicating', async () => {
      await api.createConfig(this.installId!, name, copy)
      curveColors.copyConfig(configKey(this.installId, this.configName)!, configKey(this.installId, name)!)
      curveOrder.copyConfig(configKey(this.installId, this.configName)!, configKey(this.installId, name)!)
      await this.refreshInfo()
      await this.openConfig(name)
    })
  }

  async renameConfig() {
    if (!this.installId || !this.configName) return
    const from = this.configName
    const name = await dialogs.prompt({
      title: 'Rename configuration',
      message:
        from === this.activeConfig
          ? 'fan-control uses this configuration; it will keep using it under the new name.'
          : undefined,
      label: 'Name',
      initial: from,
      confirmLabel: 'Rename',
      validate: (v) =>
        v === from ? 'That is its name already.' : configNameProblem(v, this.configs.map((c) => c.name).filter((n) => n !== from)),
    })
    if (!name) return
    await this.run('Renaming', async () => {
      await api.renameConfig(this.installId!, from, name)
      curveColors.moveConfig(configKey(this.installId, from)!, configKey(this.installId, name)!)
      curveOrder.moveConfig(configKey(this.installId, from)!, configKey(this.installId, name)!)
      this.configName = name
      await this.refreshInfo()
    })
  }

  async deleteConfig() {
    if (!this.installId || !this.configName) return
    const name = this.configName
    const warning = name === this.activeConfig ? ' fan-control uses it: it will start with no configuration next time.' : ''
    const ok = await dialogs.confirm(
      'Delete configuration',
      `Delete "${name}"? A copy is kept in the editor's backups.${warning}`,
      'Delete',
      true,
    )
    if (!ok) return
    await this.run('Deleting', async () => {
      await api.deleteConfig(this.installId!, name)
      curveColors.dropConfig(configKey(this.installId, name)!)
      curveOrder.dropConfig(configKey(this.installId, name)!)
      this.clearConfig()
      await this.loadInstall()
    })
  }

  /** Before leaving the configuration: save, discard, or stay. Returns
   * whether to go on. */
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
      await api.createCacheDir(this.installId!)
      await this.refreshInfo()
    })
  }

  async clearCachedConfig() {
    await this.run('Removing the cached copy', async () => {
      await api.clearCachedConfig(this.installId!)
      await this.refreshInfo()
    })
  }

  openFolder(which: 'config' | 'backups') {
    if (this.installId) api.openFolder(this.installId, which).catch((e) => this.toast('error', errorMessage(e)))
  }

  /** Shows an item: switches to its tab, scrolls to it and highlights it. */
  reveal(type: 'fan' | 'curve' | 'temperature', name: string) {
    this.view = type === 'temperature' ? 'temperatures' : 'curves'
    // A new object each time, so revealing the same item again still fires.
    this.revealed = { type, name }
    // Forgotten once shown, so the item is not shown again when it is next
    // drawn (on coming back to its tab, say).
    const shown = this.revealed
    setTimeout(() => {
      if (this.revealed === shown) this.revealed = null
    }, 1700)
  }

  toast(tone: Toast['tone'], message: string, action?: Toast['action']) {
    const id = ++this.#toastId
    this.toasts = [...this.toasts, { id, tone, message, action }]
    setTimeout(() => this.dismiss(id), tone === 'error' ? 9000 : action ? 8000 : 4500)
  }

  dismiss(id: number) {
    this.toasts = this.toasts.filter((t) => t.id !== id)
  }

  /** Runs an action with a busy label, reporting its failure. Returns
   * whether it succeeded. */
  async run(label: string, action: () => Promise<void>): Promise<boolean> {
    this.busy = label
    try {
      await action()
      return true
    } catch (e) {
      if (e instanceof Silent) return false
      if (isBackendError(e) && e.kind === 'elevationCancelled') this.toast('info', 'Cancelled: administrator permission was not given.')
      else this.toast('error', errorMessage(e))
      return false
    } finally {
      this.busy = null
    }
  }
}

/** A failure already dealt with, that needs no message. */
class Silent extends Error {}

export const studio = new Studio()
