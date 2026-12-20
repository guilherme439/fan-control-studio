// Reordering a grid by dragging its cards: the dragged card follows the
// pointer, and the cards between its place and its landing place move one
// place along.

/** A card's place in the grid, from the grid's top-left corner. */
interface Slot {
  left: number
  top: number
  width: number
  height: number
}

interface Drag {
  from: number
  /** Where the card lands if dropped now. */
  to: number
  startX: number
  startY: number
  /** How far the card has followed the pointer. */
  dx: number
  dy: number
  /** Each card's place when the drag began. */
  slots: Slot[]
}

export class GridDrag {
  current = $state<Drag | null>(null)

  /** Where the dragged card lands, outlined while it is dragged. */
  landing = $derived(this.current ? this.current.slots[this.current.to] : null)

  /** `move` is called with the card's old and new places when it is dropped elsewhere. */
  constructor(private readonly move: (from: number, to: number) => void) {}

  start(e: PointerEvent, index: number, cards: HTMLElement[], grid: HTMLElement) {
    if (e.button !== 0) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    const origin = grid.getBoundingClientRect()
    const slots = cards.map((card) => {
      const box = card.getBoundingClientRect()
      return { left: box.left - origin.left, top: box.top - origin.top, width: box.width, height: box.height }
    })
    this.current = { from: index, to: index, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0, slots }
  }

  /** Lands the card on the place whose middle is nearest the dragged card's middle. */
  follow(e: PointerEvent) {
    const drag = this.current
    if (!drag) return
    const { from, slots } = drag
    drag.dx = e.clientX - drag.startX
    drag.dy = e.clientY - drag.startY
    const x = middleX(slots[from]) + drag.dx
    const y = middleY(slots[from]) + drag.dy
    const distances = slots.map((slot) => Math.hypot(middleX(slot) - x, middleY(slot) - y))
    drag.to = distances.indexOf(Math.min(...distances))
  }

  end() {
    if (!this.current) return
    const { from, to } = this.current
    this.current = null
    if (to !== from) this.move(from, to)
  }

  /** How far the card at `index` is moved: with the pointer for the dragged
   * one, one place along for one between its place and its landing place. */
  offsetOf(index: number): { x: number; y: number } {
    const drag = this.current
    if (!drag) return { x: 0, y: 0 }
    const { from, to, slots } = drag
    if (index === from) return { x: drag.dx, y: drag.dy }
    const along = from < to && index > from && index <= to ? -1 : to < from && index >= to && index < from ? 1 : 0
    const target = slots[index + along]
    return { x: target.left - slots[index].left, y: target.top - slots[index].top }
  }
}

function middleX(slot: Slot): number {
  return slot.left + slot.width / 2
}

function middleY(slot: Slot): number {
  return slot.top + slot.height / 2
}
