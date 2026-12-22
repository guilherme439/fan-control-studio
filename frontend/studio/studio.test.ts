// The editor's state, with fan-control replaced by a small fake: no Tauri, no
// fan-control, no files.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FanControlStatus } from '../fan-control/client'
import { toHardware } from '../fan-control/hardware'
import type { PointsCurve, StudioConfig } from './config'

const fanControl = vi.hoisted(() => ({
  environment: vi.fn(),
  status: vi.fn(),
  readConfig: vi.fn(),
  saveConfig: vi.fn(),
  createConfig: vi.fn(),
  deleteConfig: vi.fn(),
  renameConfig: vi.fn(),
  useConfig: vi.fn(),
  start: vi.fn(),
  readHardware: vi.fn(),
  readHardwareAtLaunch: vi.fn(),
  createCacheDir: vi.fn(),
  clearCachedConfig: vi.fn(),
  openFolder: vi.fn(),
  openUrl: vi.fn(),
}))

vi.mock('../fan-control/client', () => ({ fanControl }))

type Studio = (typeof import('./studio.svelte'))['studio']
type Dialogs = (typeof import('./dialogs.svelte'))['dialogs']
type Toasts = (typeof import('./toasts.svelte'))['toasts']

let studio: Studio
let dialogs: Dialogs
let toasts: Toasts

/** The configurations the fake fan-control holds. */
let disk: Record<string, StudioConfig>
let status: FanControlStatus

function quiet(): StudioConfig {
  return {
    fans: [{ name: 'CPU Fan', output: 'c1', curve: 'CPU curve', driven: true }],
    curves: [{ shape: 'points', name: 'CPU curve', temperature: 'CPU', points: [{ temp: 40, speed: 30 }, { temp: 80, speed: 100 }] }],
    temperatures: [{ type: 'sensor', name: 'CPU', sensor: 't1' }],
    speedSensors: [],
  }
}

function loud(): StudioConfig {
  const config = quiet()
  config.curves.push({ shape: 'fixed', name: 'Max', speed: 100 })
  return config
}

/** fan-control with every configuration on disk, using "Quiet". */
function fanControlStatus(): FanControlStatus {
  return {
    currentConfig: 'Quiet',
    allControlsDisabled: false,
    reloadsConfig: true,
    configs: Object.keys(disk).map((name) => ({ name })),
    hardware: null,
    hardwareError: null,
    running: false,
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
  await studio.loadStatus()
  expect(studio.configName).toBe(name)
}

const firstPoint = (config: StudioConfig) => (config.curves[0] as PointsCurve).points[0]
const setSpeed = (speed: number) => studio.edit((config) => (firstPoint(config).speed = speed))
const speed = () => firstPoint(studio.config!).speed
const addSecondCpu = (config: StudioConfig) => config.curves.push({ shape: 'fixed', name: 'CPU', speed: 50 })

beforeEach(async () => {
  for (const mock of Object.values(fanControl)) mock.mockReset()
  disk = { Quiet: quiet(), Loud: loud() }
  status = fanControlStatus()
  fanControl.status.mockImplementation(async () => status)
  fanControl.readConfig.mockImplementation(async (name: string) => ({ config: structuredClone(disk[name]), revision: `rev-${name}` }))
  fanControl.saveConfig.mockImplementation(async (name: string, config: StudioConfig) => {
    disk[name] = config
    return `rev-${name}-saved`
  })
  fanControl.createConfig.mockImplementation(async (name: string, config: StudioConfig) => {
    disk[name] = config
    status = fanControlStatus()
  })

  // A fresh editor for every test.
  vi.resetModules()
  ;({ studio } = await import('./studio.svelte'))
  ;({ dialogs } = await import('./dialogs.svelte'))
  ;({ toasts } = await import('./toasts.svelte'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('opening', () => {
  it('opens the configuration fan-control uses', async () => {
    await open()

    expect(studio.config).toEqual(quiet())
    expect(studio.revision).toBe('rev-Quiet')
    expect(studio.dirty).toBe(false)
  })

  it('stays on the open configuration when reloading, if it is still there', async () => {
    await open()
    await studio.switchConfig('Loud')

    await studio.loadStatus()

    expect(studio.configName).toBe('Loud')
  })

  it('skips a configuration fan-control cannot read, even the one it uses', async () => {
    status.configs = [{ name: 'Quiet', error: 'expected `=`' }, { name: 'Loud' }]

    await studio.loadStatus()

    expect(studio.configName).toBe('Loud')
  })

  it('has nothing open when there is no configuration', async () => {
    status.configs = []

    await studio.loadStatus()

    expect(studio.config).toBeNull()
    expect(studio.dirty).toBe(false)
  })
})

describe('undo and redo', () => {
  beforeEach(() => open())

  it('records nothing for an edit that changes nothing', () => {
    setSpeed(30)
    studio.edit(() => {})

    expect(studio.history.past).toEqual([])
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
    expect(studio.history.future).toEqual([])
    studio.redo()
    expect(speed()).toBe(50)
  })

  it('keeps the last 200 steps', () => {
    for (let step = 1; step <= 205; step++) setSpeed(30 + step)
    expect(studio.history.past).toHaveLength(200)

    for (let step = 0; step < 250; step++) studio.undo()

    // The state before the sixth edit: the first five steps were dropped.
    expect(speed()).toBe(35)
  })

  it('records a drag as one step, and none if it ends where it began', () => {
    studio.beginGesture()
    for (const value of [32, 36, 41, 45]) firstPoint(studio.config!).speed = value
    studio.endGesture()
    expect(studio.history.past).toHaveLength(1)
    studio.undo()
    expect(speed()).toBe(30)

    studio.beginGesture()
    firstPoint(studio.config!).speed = 60
    firstPoint(studio.config!).speed = 30
    studio.endGesture()
    expect(studio.history.past).toHaveLength(0)

    studio.endGesture() // without a start: nothing
    expect(studio.history.past).toHaveLength(0)
  })

  it('starts a fresh history for each configuration', async () => {
    setSpeed(45)

    const switching = studio.switchConfig('Loud')
    await answer('discard')
    await switching

    expect(studio.configName).toBe('Loud')
    expect(studio.history.past).toEqual([])
    expect(studio.history.future).toEqual([])
  })
})

describe('saving', () => {
  beforeEach(() => open())

  it('sends the revision it opened, and keeps the one the save returns', async () => {
    setSpeed(25)

    expect(await studio.save()).toBe(true)
    expect(fanControl.saveConfig).toHaveBeenCalledWith('Quiet', studio.config, 'rev-Quiet', false)
    expect(studio.revision).toBe('rev-Quiet-saved')
    expect(studio.dirty).toBe(false)
    expect(studio.busy).toBeNull()

    setSpeed(26)
    await studio.save()
    expect(fanControl.saveConfig.mock.calls[1][2]).toBe('rev-Quiet-saved')
  })

  it('leaves edits made while saving unsaved', async () => {
    let finish!: (revision: string) => void
    fanControl.saveConfig.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    setSpeed(25)

    const saving = studio.save()
    expect(studio.busy).toBe('Saving')
    setSpeed(26)
    finish('rev-2')

    expect(await saving).toBe(true)
    expect(firstPoint(fanControl.saveConfig.mock.calls[0][1]).speed).toBe(25)
    expect(studio.dirty).toBe(true)
  })

  it('refuses to save what fan-control could not load', async () => {
    studio.edit(addSecondCpu)

    expect(await studio.save()).toBe(false)
    expect(fanControl.saveConfig).not.toHaveBeenCalled()
    expect(toasts.list[0]).toMatchObject({ tone: 'error' })
    expect(studio.dirty).toBe(true)
  })

  it('says what went wrong when fan-control fails, and is not busy afterwards', async () => {
    fanControl.saveConfig.mockRejectedValueOnce({ kind: 'io', message: 'Access is denied.' })
    setSpeed(25)

    expect(await studio.save()).toBe(false)
    expect(toasts.list.map((toast) => [toast.tone, toast.message])).toEqual([['error', 'Access is denied.']])
    expect(studio.busy).toBeNull()
    expect(studio.dirty).toBe(true)
  })

  describe('when the file changed since it was opened', () => {
    beforeEach(() => {
      fanControl.saveConfig.mockRejectedValueOnce({ kind: 'conflict', message: 'changed' })
      firstPoint(disk.Quiet).speed = 77 // the other change
      setSpeed(25)
    })

    it('can replace it with this version', async () => {
      const saving = studio.save()
      expect((await question()).title).toBe('The file changed')
      await answer('overwrite')

      expect(await saving).toBe(true)
      expect(fanControl.saveConfig).toHaveBeenLastCalledWith('Quiet', expect.anything(), 'rev-Quiet', true)
      expect(firstPoint(disk.Quiet).speed).toBe(25)
      expect(studio.dirty).toBe(false)
    })

    it('can discard this version for the one on disk', async () => {
      const saving = studio.save()
      await answer('reload')

      expect(await saving).toBe(false)
      expect(speed()).toBe(77)
      expect(studio.dirty).toBe(false)
      expect(studio.history.past).toEqual([])
      expect(toasts.list).toEqual([])
    })

    it('can be left for later, keeping the edits', async () => {
      const saving = studio.save()
      await answer('cancel')

      expect(await saving).toBe(false)
      expect(speed()).toBe(25)
      expect(studio.dirty).toBe(true)
      expect(toasts.list).toEqual([])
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
    expect(fanControl.readConfig).toHaveBeenCalledTimes(1)
  })

  it("drops the edits on Don't save", async () => {
    setSpeed(25)

    const switching = studio.switchConfig('Loud')
    await answer('discard')
    await switching

    expect(studio.configName).toBe('Loud')
    expect(fanControl.saveConfig).not.toHaveBeenCalled()
  })

  it('saves first on Save, and stays if the save fails', async () => {
    setSpeed(25)
    let switching = studio.switchConfig('Loud')
    await answer('save')
    await switching

    expect(firstPoint(disk.Quiet).speed).toBe(25)
    expect(studio.configName).toBe('Loud')

    setSpeed(26)
    fanControl.saveConfig.mockRejectedValueOnce({ kind: 'io', message: 'Disk full' })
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
    expect(fanControl.createConfig).not.toHaveBeenCalled()
  })
})

describe('managing configurations', () => {
  beforeEach(() => open())

  it('creates a new configuration from the hardware list, under a free name, and opens it', async () => {
    status.hardware = toHardware({
      Control: [
        { name: 'CPU Fan', id: 'c1' },
        { name: 'Rear Fan', id: 'c2' },
      ],
      Fan: [],
      Temp: [{ name: 'CPU', id: 't1' }],
    })

    const creating = studio.newConfig()
    const prompt = await question()
    if (prompt.type !== 'prompt') throw new Error('expected a prompt')
    expect(prompt.validate('loud')).toBe('There is already a configuration with that name.')
    expect(prompt.validate('Silent')).toBeNull()
    prompt.resolve('Silent')
    await creating

    expect(fanControl.createConfig).toHaveBeenCalledWith('Silent', {
      fans: [
        { name: 'CPU Fan', output: 'c1', driven: false },
        { name: 'Rear Fan', output: 'c2', driven: false },
      ],
      curves: [],
      temperatures: [],
      speedSensors: [],
    })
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

    expect(fanControl.renameConfig).toHaveBeenCalledWith('Quiet', 'quiet')
    expect(studio.configName).toBe('quiet')
  })

  it('deletes only when confirmed, then opens another configuration', async () => {
    let deleting = studio.deleteConfig()
    await answer('cancel')
    await deleting
    expect(fanControl.deleteConfig).not.toHaveBeenCalled()

    fanControl.deleteConfig.mockImplementation(async (name: string) => {
      delete disk[name]
      status = fanControlStatus() // still names "Quiet" as the one fan-control uses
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

    const duplicating = studio.duplicateConfig()
    const prompt = await question()
    if (prompt.type !== 'prompt') throw new Error('expected a prompt')
    expect(prompt.initial).toBe('Quiet copy')
    expect(prompt.message).toContain('unsaved changes')
    prompt.resolve('Quiet copy')
    await duplicating

    expect(firstPoint(disk['Quiet copy']).speed).toBe(25)
    expect(firstPoint(disk.Quiet).speed).toBe(30)
    expect(studio.configName).toBe('Quiet copy')
  })
})

describe('choosing the configuration fan-control uses', () => {
  beforeEach(async () => {
    await open()
    await studio.switchConfig('Loud')
    fanControl.useConfig.mockImplementation(async (name: string) => {
      status = { ...status, currentConfig: name }
    })
  })

  it('saves unsaved changes first', async () => {
    status.running = true
    setSpeed(25)

    await studio.useConfig()

    expect(fanControl.saveConfig.mock.invocationCallOrder[0]).toBeLessThan(fanControl.useConfig.mock.invocationCallOrder[0])
    expect(fanControl.useConfig).toHaveBeenCalledWith('Loud')
    expect(studio.isActive).toBe(true)
    expect(toasts.list.at(-1)).toMatchObject({ tone: 'success', message: 'fan-control now uses "Loud".' })
  })

  it('stays on the other one when saving fails', async () => {
    studio.edit(addSecondCpu)

    await studio.useConfig()

    expect(fanControl.useConfig).not.toHaveBeenCalled()
  })

  it('only saves when fan-control uses it already', async () => {
    await studio.switchConfig('Quiet')
    setSpeed(25)

    await studio.useConfig()

    expect(fanControl.saveConfig).toHaveBeenCalled()
    expect(fanControl.useConfig).not.toHaveBeenCalled()
  })

  it('does not claim a change fan-control is set not to notice', async () => {
    status = { ...status, running: true, reloadsConfig: false }

    await studio.useConfig()

    expect(toasts.list).toEqual([])
  })

  it('offers to start fan-control when it was not running', async () => {
    await studio.useConfig()

    expect(fanControl.saveConfig).not.toHaveBeenCalled()
    expect(toasts.list.at(-1)).toMatchObject({ tone: 'info', action: { label: 'Start it now' } })
  })
})

describe('hardware', () => {
  beforeEach(() => open())

  it('checks the configuration against a hardware list just read', async () => {
    const hardware = toHardware({ Control: [{ name: 'Other', id: 'c9' }], Fan: [], Temp: [{ name: 'CPU', id: 't1' }] })
    fanControl.readHardware.mockResolvedValue(hardware)
    expect(studio.issues).toEqual([])

    await studio.readHardware()

    expect(studio.hardware).toEqual(hardware)
    expect(studio.issues.map((issue) => issue.message)).toEqual(['"CPU Fan" uses a fan output this computer does not have (c1).'])
  })

  it('reports a refused administrator prompt as a cancellation, not an error', async () => {
    fanControl.readHardware.mockRejectedValue({ kind: 'elevationCancelled', message: 'The operation was canceled by the user.' })

    await studio.readHardware()

    expect(toasts.list.map((toast) => toast.tone)).toEqual(['info'])
    expect(studio.busy).toBeNull()
  })
})
