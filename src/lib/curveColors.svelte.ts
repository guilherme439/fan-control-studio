// The color each curve has. Colors belong to the editor, not to
// fan-control: they are kept on this computer, per configuration, and never
// written into a configuration file.

import { untrack } from 'svelte'
import { assignColors } from './colors'

/** Configuration (installation and name) → curve name → color. */
type Saved = Record<string, Record<string, string>>

const STORAGE_KEY = 'fan-control-studio.curve-colors'

function load(): Saved {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    const saved = raw ? JSON.parse(raw) : {}
    return saved && typeof saved === 'object' ? saved : {}
  } catch {
    return {}
  }
}

class CurveColors {
  #saved = $state<Saved>(load())
  /** The configuration whose colors are in use. */
  #key = $state<string | null>(null)
  /** The open configuration's curves, in order. */
  #names = $state<string[]>([])

  /** Every open curve's color. */
  readonly colors = $derived(assignColors(this.#names, (this.#key && this.#saved[this.#key]) || {}))

  colorOf(name: string): string | undefined {
    return this.colors.get(name)
  }

  /** Follows the open configuration and its curves, and keeps the colors
   * new curves were given. A configuration's colors for curves it no longer
   * has are forgotten when it is opened again, not on deletion, so undoing
   * a deletion brings the color back. */
  track(key: string | null, names: string[]) {
    // Called from an effect: what it reads here is not what the effect
    // should depend on.
    untrack(() => this.#track(key, names))
  }

  #track(key: string | null, names: string[]) {
    const opening = key !== this.#key
    this.#key = key
    this.#names = names
    if (!key) return
    const before = this.#saved[key] ?? {}
    const next: Record<string, string> = opening ? {} : { ...before }
    if (opening) for (const name of names) if (before[name]) next[name] = before[name]
    for (const [name, color] of this.colors) next[name] = color
    this.#update(key, next)
  }

  /** Gives a curve a color of its own choosing. */
  set(name: string, color: string) {
    if (this.#key) this.#update(this.#key, { ...this.#saved[this.#key], [name]: color })
  }

  /** A renamed curve keeps its color. The old name keeps it too, so undoing
   * the rename does not lose it. */
  rename(from: string, to: string) {
    const color = this.colorOf(from)
    if (color) this.set(to, color)
  }

  /** Follows a configuration being renamed, copied or deleted. */
  moveConfig(from: string, to: string) {
    this.copyConfig(from, to)
    this.dropConfig(from)
  }

  copyConfig(from: string, to: string) {
    if (this.#saved[from]) this.#update(to, { ...this.#saved[from] })
  }

  dropConfig(key: string) {
    if (!(key in this.#saved)) return
    const rest = { ...this.#saved }
    delete rest[key]
    this.#saved = rest
    this.#store()
  }

  #update(key: string, colors: Record<string, string>) {
    const current = this.#saved[key] ?? {}
    const same =
      Object.keys(current).length === Object.keys(colors).length && Object.entries(colors).every(([n, c]) => current[n] === c)
    if (same) return
    this.#saved = { ...this.#saved, [key]: colors }
    this.#store()
  }

  #store() {
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(this.#saved))
    } catch {
      // Colors are a nicety; not keeping them is no reason to fail.
    }
  }
}

export const curveColors = new CurveColors()

/** The key the editor's own data (curve colors and order) is kept under,
 * for a configuration of an installation. */
export function configKey(installId: string | null, configName: string | null): string | null {
  return installId && configName ? `${installId}/${configName}` : null
}
