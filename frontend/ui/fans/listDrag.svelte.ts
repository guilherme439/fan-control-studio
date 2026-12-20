// Reordering a vertical list by dragging its cards: the dragged card follows
// the pointer, and the others slide aside to open its landing place.

/** The space between two cards, as the list's CSS sets it. */
const CARD_GAP = 8

interface Slot {
  top: number
  height: number
}

interface Drag {
  from: number
  /** Where the card lands if dropped now. */
  to: number
  startY: number
  /** How far the card has followed the pointer. */
  offset: number
  /** Each card's place when the drag began, from the top of the list. */
  slots: Slot[]
}

export class ListDrag {
  current = $state<Drag | null>(null)

  /** Where the dragged card lands, outlined while it is dragged. */
  landing = $derived.by((): Slot | null => {
    if (!this.current) return null
    const { from, to, slots } = this.current
    const top = to > from ? slots[to].top + slots[to].height - slots[from].height : slots[to].top
    return { top, height: slots[from].height }
  })

  /** `move` is called with the card's old and new places when it is dropped elsewhere. */
  constructor(private readonly move: (from: number, to: number) => void) {}

  start(e: PointerEvent, index: number, cards: HTMLElement[], list: HTMLElement) {
    if (e.button !== 0) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    const listTop = list.getBoundingClientRect().top
    const slots = cards.map((card) => {
      const box = card.getBoundingClientRect()
      return { top: box.top - listTop, height: box.height }
    })
    this.current = { from: index, to: index, startY: e.clientY, offset: 0, slots }
  }

  /** Lands the card after every other card whose middle is above the dragged card's middle. */
  follow(e: PointerEvent) {
    const drag = this.current
    if (!drag) return
    const { from, slots } = drag
    drag.offset = e.clientY - drag.startY
    const middle = slots[from].top + slots[from].height / 2 + drag.offset
    drag.to = slots.filter((slot, index) => index !== from && slot.top + slot.height / 2 < middle).length
  }

  end() {
    if (!this.current) return
    const { from, to } = this.current
    this.current = null
    if (to !== from) this.move(from, to)
  }

  /** How far the card at `index` is moved: with the pointer for the dragged
   * one, aside for one in the way of its landing place. */
  offsetOf(index: number): number {
    const drag = this.current
    if (!drag) return 0
    const { from, to, slots } = drag
    if (index === from) return drag.offset
    const room = slots[from].height + CARD_GAP
    if (from < to && index > from && index <= to) return -room
    if (to < from && index >= to && index < from) return room
    return 0
  }
}
