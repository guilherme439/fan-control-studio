// How the editor looks, as the person using it chose: kept on this
// computer, not in any configuration.

export const CARD_SIZES = [
  { id: 'S', label: 'Small', width: 316 },
  { id: 'M', label: 'Medium', width: 385 },
  { id: 'L', label: 'Large', width: 470 },
  { id: 'XL', label: 'Extra large', width: 580 },
] as const

export type CardSize = (typeof CARD_SIZES)[number]['id']

const STORAGE_KEY = 'fan-control-studio.view'
const DEFAULT_SIZE: CardSize = 'L'

interface Saved {
  cardSize?: string
}

function load(): Saved {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? '{}')
    return saved && typeof saved === 'object' ? saved : {}
  } catch {
    return {}
  }
}

class View {
  #cardSize = $state<CardSize>(
    CARD_SIZES.find((s) => s.id === load().cardSize)?.id ?? DEFAULT_SIZE,
  )

  get cardSize(): CardSize {
    return this.#cardSize
  }

  set cardSize(size: CardSize) {
    this.#cardSize = size
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify({ cardSize: size } satisfies Saved))
    } catch {
      // Not keeping it for next time is no reason to fail.
    }
  }

  /** A curve card's width, in pixels. */
  get cardWidth(): number {
    return CARD_SIZES.find((s) => s.id === this.#cardSize)!.width
  }
}

export const view = new View()
