// Undo and redo, as snapshots of the configuration.

const LIMIT = 200

export class History {
  /** The states to go back to, the latest last. */
  past = $state<string[]>([])
  /** The states undone, to go forward to, the latest undone last. */
  future = $state<string[]>([])

  /** Keeps `before` as the state to go back to, and forgets what could be redone. */
  record(before: string) {
    this.past = [...this.past.slice(-(LIMIT - 1)), before]
    this.future = []
  }

  /** The state before `current`, or null when there is none. */
  undo(current: string): string | null {
    const previous = this.past.at(-1)
    if (previous === undefined) return null
    this.past = this.past.slice(0, -1)
    this.future = [...this.future, current]
    return previous
  }

  /** The state `current` was undone from, or null when there is none. */
  redo(current: string): string | null {
    const next = this.future.at(-1)
    if (next === undefined) return null
    this.future = this.future.slice(0, -1)
    this.past = [...this.past, current]
    return next
  }

  clear() {
    this.past = []
    this.future = []
  }
}
