// The color of each curve, per configuration.

import { untrack } from 'svelte'
import { assignColors } from './colors'
import { loadPerConfig, storePreference } from './storage'

/** Curve name to color. */
type Colors = Record<string, string>

const STORAGE_KEY = 'fan-control-studio.curve-colors'

class CurveColors {
  #saved = $state<Record<string, Colors>>(loadPerConfig(STORAGE_KEY))
  /** The open configuration's name. */
  #config = $state<string | null>(null)
  /** The open configuration's curves, in order. */
  #curves = $state<string[]>([])

  /** Every open curve's color. */
  readonly colors = $derived(assignColors(this.#curves, (this.#config && this.#saved[this.#config]) || {}))

  colorOf(curve: string): string | undefined {
    return this.colors.get(curve)
  }

  /** Follows the open configuration and its curves, and keeps the colors new
   * curves were given. A configuration forgets the colors of curves it no
   * longer has when it is opened again, not on deletion, so undoing a
   * deletion brings the color back. */
  track(config: string | null, curves: string[]) {
    // Called from an effect, which should not depend on what this reads.
    untrack(() => this.#track(config, curves))
  }

  #track(config: string | null, curves: string[]) {
    const opening = config !== this.#config
    this.#config = config
    this.#curves = curves
    if (!config) return
    const before = this.#saved[config] ?? {}
    const next: Colors = opening ? {} : { ...before }
    if (opening) for (const curve of curves) if (before[curve]) next[curve] = before[curve]
    for (const [curve, color] of this.colors) next[curve] = color
    this.#update(config, next)
  }

  set(curve: string, color: string) {
    if (this.#config) this.#update(this.#config, { ...this.#saved[this.#config], [curve]: color })
  }

  /** A renamed curve keeps its color. The old name keeps it too, so undoing the rename does not lose it. */
  rename(from: string, to: string) {
    const color = this.colorOf(from)
    if (color) this.set(to, color)
  }

  moveConfig(from: string, to: string) {
    this.copyConfig(from, to)
    this.dropConfig(from)
  }

  copyConfig(from: string, to: string) {
    if (this.#saved[from]) this.#update(to, { ...this.#saved[from] })
  }

  dropConfig(config: string) {
    if (!(config in this.#saved)) return
    const rest = { ...this.#saved }
    delete rest[config]
    this.#saved = rest
    storePreference(STORAGE_KEY, this.#saved)
  }

  #update(config: string, colors: Colors) {
    const current = this.#saved[config] ?? {}
    const sameCount = Object.keys(current).length === Object.keys(colors).length
    if (sameCount && Object.entries(colors).every(([curve, color]) => current[curve] === color)) return
    this.#saved = { ...this.#saved, [config]: colors }
    storePreference(STORAGE_KEY, this.#saved)
  }
}

export const curveColors = new CurveColors()
