// The order curve cards show in. Like curve colors, it belongs to the
// editor: kept on this computer, per configuration, and never written into a
// configuration file, which keeps curves grouped by type.

/** Configuration (installation and name) → curve names, in order. */
type Saved = Record<string, string[]>

const STORAGE_KEY = 'fan-control-studio.curve-order'

function load(): Saved {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    const saved = raw ? JSON.parse(raw) : {}
    return saved && typeof saved === 'object' ? saved : {}
  } catch {
    return {}
  }
}

class CurveOrder {
  #saved = $state<Saved>(load())

  /** `items` in configuration `key`'s order: the ones it has a place for
   * first, then the rest in the order they come. */
  arrange<T>(key: string | null, items: T[], nameOf: (item: T) => string): T[] {
    const order = (key && this.#saved[key]) || []
    const places = new Map(order.map((name, i) => [name, i]))
    return items
      .map((item, i) => ({ item, place: places.get(nameOf(item)) ?? order.length + i }))
      .sort((a, b) => a.place - b.place)
      .map((entry) => entry.item)
  }

  /** Keeps `names` as configuration `key`'s order. */
  set(key: string | null, names: string[]) {
    if (!key) return
    this.#saved = { ...this.#saved, [key]: names }
    this.#store()
  }

  /** A renamed curve keeps its place. The old name keeps it too, so undoing
   * the rename does not lose it. */
  rename(key: string | null, from: string, to: string) {
    const order = key ? this.#saved[key] : undefined
    if (!order) return
    const rest = order.filter((name) => name !== to)
    const at = rest.indexOf(from)
    if (at < 0) return
    this.set(key, [...rest.slice(0, at + 1), to, ...rest.slice(at + 1)])
  }

  /** Follows a configuration being renamed, copied or deleted. */
  moveConfig(from: string, to: string) {
    this.copyConfig(from, to)
    this.dropConfig(from)
  }

  copyConfig(from: string, to: string) {
    if (this.#saved[from]) this.set(to, [...this.#saved[from]])
  }

  dropConfig(key: string) {
    if (!(key in this.#saved)) return
    const rest = { ...this.#saved }
    delete rest[key]
    this.#saved = rest
    this.#store()
  }

  #store() {
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(this.#saved))
    } catch {
      // The order is a nicety; not keeping it is no reason to fail.
    }
  }
}

export const curveOrder = new CurveOrder()
