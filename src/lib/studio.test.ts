// The editor's state, with the backend replaced by a small fake: no Tauri,
// no fan-control, no files.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Config, HardwareList, InstallState } from './types'

const api = vi.hoisted(() => ({
  environment: vi.fn(),
  installState: vi.fn(),
  readConfig: vi.fn(),
  saveConfig: vi.fn(),
  createConfig: vi.fn(),
  deleteConfig: vi.fn(),
  renameConfig: vi.fn(),
  applyConfig: vi.fn(),
  startFanControl: vi.fn(),
  refreshHardware: vi.fn(),
  refreshHardwareAtLaunch: vi.fn(),
  createCacheDir: vi.fn(),
  clearCachedConfig: vi.fn(),
  openFolder: vi.fn(),
  openUrl: vi.fn(),
}))

vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./api')>()), api }))

type Studio = (typeof import('./studio.svelte'))['studio']
type Dialogs = (typeof import('./dialogs.svelte'))['dialogs']

let studio: Studio
let dialogs: Dialogs
let configNameProblem: (typeof import('./studio.svelte'))['configNameProblem']

/** The configuration files the fake backend holds. */
let disk: Record<string, Config>
let info: InstallState

function quiet(): Config {
  return {
    Control: [{ name: 'CPU Fan', id: 'c1', input: 'CPU curve', active: true }],
    Fan: [],
    Temp: [{ name: 'CPU', id: 't1' }],
    CustomTemp: [],
    Graph: [{ name: 'CPU curve', input: 'CPU', coord: [{ temp: 40, percent: 30 }, { temp: 80, percent: 100 }] }],
    Flat: [],
    Linear: [],
    Target: [],
  }
}

function state(): InstallState {
  return {
    settings: { exists: true, currentConfig: 'Quiet', inactive: false },
    configs: Object.keys(disk).map((name) => ({ name })),
    hardware: null,
    running: [],
    cacheDirExists: true,
    hasCachedConfig: false,
  }
}

/** Waits for the editor to ask something, and returns the question. */
async function question() {
  await vi.waitFor(() => {
    if (!dialogs.current) throw new Error('no question asked')
  })
  return dialogs.current!
}

async function answer(value: string | null) {
  ;(await question()).resolve(value)
}

/** Opens "Quiet", as starting the editor would. */
async function open(name = 'Quiet') {
  studio.installId = 'win'
  await studio.loadInstall()
  expect(studio.configName).toBe(name)
}

const setSpeed = (percent: number) => studio.edit((c) => (c.Graph[0].coord[0].percent = percent))
const speed = () => studio.config!.Graph[0].coord[0].percent

beforeEach(async () => {
  for (const f of Object.values(api)) f.mockReset()
  disk = { Quiet: quiet(), Loud: { ...quiet(), Flat: [{ name: 'Max', value: 100 }] } }
  info = state()
  api.installState.mockImplementation(async () => info)
  api.readConfig.mockImplementation(async (_id: string, name: string) => ({
    name,
    config: structuredClone(disk[name]),
    revision: `rev-${name}`,
  }))
  api.saveConfig.mockImplementation(async (_id: string, name: string, config: Config) => {
    disk[name] = config
    return `rev-${name}-saved`
  })

  // A fresh editor for every test.
  vi.resetModules()
  ;({ studio, configNameProblem } = await import('./studio.svelte'))
  ;({ dialogs } = await import('./dialogs.svelte'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('opening', () => {
  it("opens the configuration fan-control uses, filling in the lists the file leaves out", async () => {
    disk.Quiet = { Control: [{ name: 'CPU Fan', active: false }] } as unknown as Config
    await open()
    expect(studio.config).toMatchObject({ Control: [{ name: 'CPU Fan' }], Graph: [], CustomTemp: [], Target: [] })
    expect(studio.revision).toBe('rev-Quiet')
    expect(studio.dirty).toBe(false)
  })

  it('stays on the open configuration when reloading, if it is still there', async () => {
    await open()
    await studio.switchConfig('Loud')
    await studio.loadInstall()
    expect(studio.configName).toBe('Loud')
  })

  it("skips a configuration fan-control cannot read, even the one it uses", async () => {
    info.configs = [{ name: 'Quiet', error: 'expected `=`' }, { name: 'Loud' }]
    studio.installId = 'win'
    await studio.loadInstall()
    expect(studio.configName).toBe('Loud')
  })

  it('has nothing open when there is no configuration', async () => {
    info.configs = []
    studio.installId = 'win'
    await studio.loadInstall()
    expect(studio.config).toBeNull()
    expect(studio.dirty).toBe(false)
  })
})

describe('undo and redo', () => {
  beforeEach(() => open())

  it('records nothing for an edit that changes nothing', () => {
    setSpeed(30)
    studio.edit(() => {})
    expect(studio.past).toEqual([])
    expect(studio.dirty).toBe(false)
  })

  it('walks back and forth, and a new edit drops what could be redone', () => {
    setSpeed(35)
    setSpeed(40)
    studio.undo()
    expect(speed()).toBe(35)
    studio.undo()
    expect(speed()).toBe(30)
    expect(studio.dirty).toBe(false)
    studio.undo() // nothing left: no change
    expect(speed()).toBe(30)

    studio.redo()
    expect(speed()).toBe(35)
    expect(studio.dirty).toBe(true)
    setSpeed(50)
    expect(studio.future).toEqual([])
    studio.redo()
    expect(speed()).toBe(50)
  })

  it('keeps the last 200 steps', () => {
    for (let i = 1; i <= 205; i++) setSpeed(30 + i)
    expect(studio.past).toHaveLength(200)
    for (let i = 0; i < 250; i++) studio.undo()
    // The state before the sixth edit: the first five steps were dropped.
    expect(speed()).toBe(35)
  })

  it('records a drag as one step, and none if it ends where it began', () => {
    studio.beginGesture()
    for (const p of [32, 36, 41, 45]) studio.config!.Graph[0].coord[0].percent = p
    studio.endGesture()
    expect(studio.past).toHaveLength(1)
    studio.undo()
    expect(speed()).toBe(30)

    studio.beginGesture()
    studio.config!.Graph[0].coord[0].percent = 60
    studio.config!.Graph[0].coord[0].percent = 30
    studio.endGesture()
    expect(studio.past).toHaveLength(0)

    studio.endGesture() // without a start: nothing
    expect(studio.past).toHaveLength(0)
  })

  it('starts a fresh history for each configuration', async () => {
    setSpeed(45)
    const switching = studio.switchConfig('Loud')
    await answer('discard')
    await switching
    expect(studio.configName).toBe('Loud')
    expect(studio.past).toEqual([])
    expect(studio.future).toEqual([])
  })
})

describe('saving', () => {
  beforeEach(() => open())

  it('sends the revision it opened, and keeps the one the save returns', async () => {
    setSpeed(25)
    expect(await studio.save()).toBe(true)
    expect(api.saveConfig).toHaveBeenCalledWith('win', 'Quiet', expect.objectContaining({ Graph: expect.any(Array) }), 'rev-Quiet', false)
    expect(studio.revision).toBe('rev-Quiet-saved')
    expect(studio.dirty).toBe(false)
    expect(studio.busy).toBeNull()

    setSpeed(26)
    await studio.save()
    expect(api.saveConfig.mock.calls[1][3]).toBe('rev-Quiet-saved')
  })

  it('leaves edits made while saving unsaved', async () => {
    let finish!: (revision: string) => void
    api.saveConfig.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    setSpeed(25)
    const saving = studio.save()
    expect(studio.busy).toBe('Saving')
    setSpeed(26)
    finish('rev-2')
    expect(await saving).toBe(true)
    expect(api.saveConfig.mock.calls[0][2].Graph[0].coord[0].percent).toBe(25)
    expect(studio.dirty).toBe(true)
  })

  it('refuses to save what fan-control could not load', async () => {
    studio.edit((c) => c.Flat.push({ name: 'CPU', value: 50 })) // a second "CPU"
    expect(await studio.save()).toBe(false)
    expect(api.saveConfig).not.toHaveBeenCalled()
    expect(studio.toasts[0]).toMatchObject({ tone: 'error' })
    expect(studio.dirty).toBe(true)
  })

  it('says what went wrong when the backend fails, and is no longer busy', async () => {
    api.saveConfig.mockRejectedValueOnce({ kind: 'io', message: 'Access is denied.' })
    setSpeed(25)
    expect(await studio.save()).toBe(false)
    expect(studio.toasts.map((t) => [t.tone, t.message])).toEqual([['error', 'Access is denied.']])
    expect(studio.busy).toBeNull()
    expect(studio.dirty).toBe(true)
  })

  describe('when the file changed since it was opened', () => {
    beforeEach(() => {
      api.saveConfig.mockRejectedValueOnce({ kind: 'conflict', message: 'changed' })
      disk.Quiet.Graph[0].coord[0].percent = 77 // the other change
      setSpeed(25)
    })

    it('can replace it with this version', async () => {
      const saving = studio.save()
      expect((await question()).title).toBe('The file changed')
      await answer('overwrite')
      expect(await saving).toBe(true)
      expect(api.saveConfig).toHaveBeenLastCalledWith('win', 'Quiet', expect.anything(), 'rev-Quiet', true)
      expect(disk.Quiet.Graph[0].coord[0].percent).toBe(25)
      expect(studio.dirty).toBe(false)
    })

    it('can discard this version for the one on disk', async () => {
      const saving = studio.save()
      await answer('reload')
      expect(await saving).toBe(false)
      expect(speed()).toBe(77)
      expect(studio.dirty).toBe(false)
      expect(studio.past).toEqual([])
      expect(studio.toasts).toEqual([])
    })

    it('can be left for later, keeping the edits', async () => {
      const saving = studio.save()
      await answer('cancel')
      expect(await saving).toBe(false)
      expect(speed()).toBe(25)
      expect(studio.dirty).toBe(true)
      expect(studio.toasts).toEqual([])
      expect(studio.busy).toBeNull()
    })
  })
})

describe('leaving unsaved changes', () => {
  beforeEach(() => open())

  it('switches straight away when nothing is unsaved', async () => {
    await studio.switchConfig('Loud')
    expect(dialogs.current).toBeNull()
    expect(studio.configName).toBe('Loud')
  })

  it('stays, with the edits, on Cancel', async () => {
    setSpeed(25)
    const switching = studio.switchConfig('Loud')
    await answer('cancel')
    await switching
    expect(studio.configName).toBe('Quiet')
    expect(speed()).toBe(25)
    expect(api.readConfig).toHaveBeenCalledTimes(1)
  })

  it("drops the edits on Don't save", async () => {
    setSpeed(25)
    const switching = studio.switchConfig('Loud')
    await answer('discard')
    await switching
    expect(studio.configName).toBe('Loud')
    expect(api.saveConfig).not.toHaveBeenCalled()
  })

  it('saves first on Save, and stays if the save fails', async () => {
    setSpeed(25)
    let switching = studio.switchConfig('Loud')
    await answer('save')
    await switching
    expect(disk.Quiet.Graph[0].coord[0].percent).toBe(25)
    expect(studio.configName).toBe('Loud')

    setSpeed(26)
    api.saveConfig.mockRejectedValueOnce({ kind: 'io', message: 'Disk full' })
    switching = studio.switchConfig('Quiet')
    await answer('save')
    await switching
    expect(studio.configName).toBe('Loud')
    expect(studio.dirty).toBe(true)
  })

  it('treats a dismissed question as Cancel', async () => {
    setSpeed(25)
    const switching = studio.switchConfig('Loud')
    await answer(null)
    await switching
    expect(studio.configName).toBe('Quiet')
  })

  it('asks before starting a new configuration, and stops there on Cancel', async () => {
    setSpeed(25)
    const creating = studio.newConfig()
    expect((await question()).title).toBe('Unsaved changes')
    await answer('cancel')
    await creating
    expect(dialogs.current).toBeNull()
    expect(api.createConfig).not.toHaveBeenCalled()
  })
})

describe('managing configurations', () => {
  const hardware: HardwareList = {
    Control: [{ name: 'CPU Fan', id: 'c1' }, { name: 'Rear Fan', id: 'c2' }],
    Fan: [],
    Temp: [{ name: 'CPU', id: 't1' }],
  }

  beforeEach(() => open())

  it('creates a new configuration from the hardware list, under a free name, and opens it', async () => {
    info.hardware = hardware
    api.createConfig.mockImplementation(async (_id: string, name: string, config: Config) => {
      disk[name] = config
      info = state()
    })
    const creating = studio.newConfig()
    const prompt = await question()
    if (prompt.type !== 'prompt') throw new Error('expected a prompt')
    expect(prompt.validate('loud')).toBe('There is already a configuration with that name.')
    expect(prompt.validate('Silent')).toBeNull()
    prompt.resolve('Silent')
    await creating
    const [, name, config] = api.createConfig.mock.calls[0]
    expect(name).toBe('Silent')
    expect(config.Control.map((c: { name: string; active: boolean }) => [c.name, c.active])).toEqual([
      ['CPU Fan', false],
      ['Rear Fan', false],
    ])
    expect(studio.configName).toBe('Silent')
  })

  it('renames, allowing a change of case but not a name already taken', async () => {
    const renaming = studio.renameConfig()
    const prompt = await question()
    if (prompt.type !== 'prompt') throw new Error('expected a prompt')
    expect(prompt.initial).toBe('Quiet')
    expect(prompt.validate('Quiet')).toBe('That is its name already.')
    expect(prompt.validate('Loud')).toBe('There is already a configuration with that name.')
    expect(prompt.validate('quiet')).toBeNull()
    prompt.resolve('quiet')
    await renaming
    expect(api.renameConfig).toHaveBeenCalledWith('win', 'Quiet', 'quiet')
    expect(studio.configName).toBe('quiet')
  })

  it('deletes only when confirmed, then opens another configuration', async () => {
    let deleting = studio.deleteConfig()
    await answer('cancel')
    await deleting
    expect(api.deleteConfig).not.toHaveBeenCalled()

    api.deleteConfig.mockImplementation(async (_id: string, name: string) => {
      delete disk[name]
      info = state() // still names "Quiet" as the one fan-control uses
    })
    deleting = studio.deleteConfig()
    const confirm = await question()
    expect(confirm.type === 'choice' && confirm.message).toContain('fan-control uses it')
    confirm.resolve('ok')
    await deleting
    expect(studio.configName).toBe('Loud')
  })

  it('duplicates with the unsaved changes included', async () => {
    setSpeed(25)
    api.createConfig.mockImplementation(async (_id: string, name: string, config: Config) => {
      disk[name] = config
      info = state()
    })
    const duplicating = studio.duplicateConfig()
    const prompt = await question()
    if (prompt.type !== 'prompt') throw new Error('expected a prompt')
    expect(prompt.initial).toBe('Quiet copy')
    expect(prompt.message).toContain('unsaved changes')
    prompt.resolve('Quiet copy')
    await duplicating
    expect(disk['Quiet copy'].Graph[0].coord[0].percent).toBe(25)
    expect(disk.Quiet.Graph[0].coord[0].percent).toBe(30)
    expect(studio.configName).toBe('Quiet copy')
  })
})

describe('applying', () => {
  beforeEach(() => open())

  it('saves unsaved changes first, then restarts fan-control with them', async () => {
    info.running = [{ pid: 42, cmd: ['fan-control'] }]
    api.applyConfig.mockResolvedValue({ wasRunning: true, started: true })
    setSpeed(25)
    await studio.apply()
    expect(api.saveConfig.mock.invocationCallOrder[0]).toBeLessThan(api.applyConfig.mock.invocationCallOrder[0])
    expect(api.applyConfig).toHaveBeenCalledWith('win', 'Quiet', false)
    expect(studio.toasts.at(-1)).toMatchObject({ tone: 'success', message: 'fan-control restarted with "Quiet".' })
  })

  it('does not apply when saving fails', async () => {
    studio.edit((c) => c.Flat.push({ name: 'CPU', value: 50 }))
    await studio.apply()
    expect(api.applyConfig).not.toHaveBeenCalled()
  })

  it('offers to start fan-control when it was not running', async () => {
    api.applyConfig.mockResolvedValue({ wasRunning: false, started: false })
    await studio.apply()
    expect(api.saveConfig).not.toHaveBeenCalled()
    expect(studio.toasts.at(-1)).toMatchObject({ tone: 'info', action: { label: 'Start it now' } })
  })
})

describe('hardware', () => {
  beforeEach(() => open())

  it('checks the configuration against a hardware list just read', async () => {
    expect(studio.issues).toEqual([])
    api.refreshHardware.mockResolvedValue({ Control: [{ name: 'Other', id: 'c9' }], Fan: [], Temp: [{ name: 'CPU', id: 't1' }] })
    await studio.refreshHardware()
    expect(studio.hardware?.Control[0].id).toBe('c9')
    expect(studio.issues.map((i) => i.message)).toEqual(['"CPU Fan" uses a fan output this computer does not have (c1).'])
  })

  it('reports a refused administrator prompt as a cancellation, not an error', async () => {
    api.refreshHardware.mockRejectedValue({ kind: 'elevationCancelled', message: 'The operation was canceled by the user.' })
    await studio.refreshHardware()
    expect(studio.toasts.map((t) => t.tone)).toEqual(['info'])
    expect(studio.busy).toBeNull()
  })
})

describe('reveal and toasts', () => {
  it('shows an item on its tab, then forgets it, without a later reveal being cut short', () => {
    vi.useFakeTimers()
    studio.reveal('temperature', 'CPU')
    expect(studio.view).toBe('temperatures')
    expect(studio.revealed).toEqual({ type: 'temperature', name: 'CPU' })

    vi.advanceTimersByTime(1000)
    studio.reveal('fan', 'CPU Fan')
    expect(studio.view).toBe('curves')
    vi.advanceTimersByTime(800) // the first one's time is up
    expect(studio.revealed).toEqual({ type: 'fan', name: 'CPU Fan' })
    vi.advanceTimersByTime(900)
    expect(studio.revealed).toBeNull()
  })

  it('keeps errors up longest, and toasts with an action longer than plain ones', () => {
    vi.useFakeTimers()
    studio.toast('info', 'Saved.')
    studio.toast('info', 'Deleted.', { label: 'Undo', run: () => {} })
    studio.toast('error', 'Failed.')
    vi.advanceTimersByTime(4500)
    expect(studio.toasts.map((t) => t.message)).toEqual(['Deleted.', 'Failed.'])
    vi.advanceTimersByTime(3500)
    expect(studio.toasts.map((t) => t.message)).toEqual(['Failed.'])
    vi.advanceTimersByTime(1000)
    expect(studio.toasts).toEqual([])
  })
})

describe('configNameProblem', () => {
  it('accepts a plain name, and one that differs only in case from a name not taken', () => {
    expect(configNameProblem('Quiet night', ['Loud'])).toBeNull()
    expect(configNameProblem('x'.repeat(100), [])).toBeNull()
  })

  it('refuses names fan-control or the file system cannot use', () => {
    for (const name of ['', '   ', ' Quiet', 'Quiet ', 'Quiet.', 'a/b', 'a\\b', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b', 'a|b']) {
      expect(configNameProblem(name, []), JSON.stringify(name)).not.toBeNull()
    }
    expect(configNameProblem('Settings', [])).toBe('fan-control uses that name for its own file.')
    expect(configNameProblem('hardware', [])).toBe('fan-control uses that name for its own file.')
    for (const name of ['CON', 'nul', 'com1', 'LPT9']) expect(configNameProblem(name, [])).toBe('Windows reserves that name.')
    expect(configNameProblem('x'.repeat(101), [])).toBe('Keep it under 100 characters.')
  })

  it('refuses a name taken in any case, since Windows file names ignore case', () => {
    expect(configNameProblem('QUIET', ['Quiet'])).toBe('There is already a configuration with that name.')
  })

  it('does not mistake a name that merely starts like a reserved one', () => {
    expect(configNameProblem('console', [])).toBeNull()
    expect(configNameProblem('settings backup', [])).toBeNull()
  })
})
