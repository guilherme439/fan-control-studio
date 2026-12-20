// The order curve cards show in, per configuration. fan-control's file keeps
// curves grouped by shape, so the order chosen here lives apart from it.

import { loadPerConfig, storePreference } from './storage'

const STORAGE_KEY = 'fan-control-studio.curve-order'

class CurveOrder {
  /** Configuration name to curve names, in order. */
  #saved = $state<Record<string, string[]>>(loadPerConfig(STORAGE_KEY))

  /** `items` in configuration `config`'s order: the ones it has a place for
   * first, then the rest in the order they come. */
  arrange<T>(config: string | null, items: T[], nameOf: (item: T) => string): T[] {
    const order = (config && this.#saved[config]) || []
    const places = new Map(order.map((name, place) => [name, place]))
    return items
      .map((item, index) => ({ item, place: places.get(nameOf(item)) ?? order.length + index }))
      .sort((a, b) => a.place - b.place)
      .map((entry) => entry.item)
  }

  set(config: string | null, names: string[]) {
    if (!config) return
    this.#saved = { ...this.#saved, [config]: names }
    storePreference(STORAGE_KEY, this.#saved)
  }

  /** A renamed curve keeps its place. The old name keeps it too, so undoing the rename does not lose it. */
  rename(config: string | null, from: string, to: string) {
    const order = config ? this.#saved[config] : undefined
    if (!order) return
    const rest = order.filter((name) => name !== to)
    const place = rest.indexOf(from)
    if (place < 0) return
    this.set(config, [...rest.slice(0, place + 1), to, ...rest.slice(place + 1)])
  }

  moveConfig(from: string, to: string) {
    this.copyConfig(from, to)
    this.dropConfig(from)
  }

  copyConfig(from: string, to: string) {
    if (this.#saved[from]) this.set(to, [...this.#saved[from]])
  }

  dropConfig(config: string) {
    if (!(config in this.#saved)) return
    const rest = { ...this.#saved }
    delete rest[config]
    this.#saved = rest
    storePreference(STORAGE_KEY, this.#saved)
  }
}

export const curveOrder = new CurveOrder()
