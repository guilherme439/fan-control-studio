// The size of the curve cards.

import { loadPreference, storePreference } from './storage'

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

function savedSize(): CardSize {
  const saved = loadPreference<Saved>(STORAGE_KEY, {})
  return CARD_SIZES.find((size) => size.id === saved.cardSize)?.id ?? DEFAULT_SIZE
}

class CardSizePreference {
  #size = $state<CardSize>(savedSize())

  get size(): CardSize {
    return this.#size
  }

  set size(size: CardSize) {
    this.#size = size
    storePreference(STORAGE_KEY, { cardSize: size } satisfies Saved)
  }

  /** A curve card's width, in pixels. */
  get width(): number {
    return CARD_SIZES.find((size) => size.id === this.#size)!.width
  }
}

export const cardSize = new CardSizePreference()
