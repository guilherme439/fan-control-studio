// Which tab shows, and showing an item: switching to its tab, scrolling to it
// and highlighting it, as when a fan is picked from a curve's list.

export type Tab = 'curves' | 'temperatures'
export type RevealedType = 'fan' | 'curve' | 'temperature'

/** How long an item stays highlighted. */
const HIGHLIGHT_MS = 1600
/** How long a reveal waits for its item to be drawn before it is forgotten. */
const REVEAL_MS = 1700

class Navigation {
  tab = $state<Tab>('curves')
  /** The item to show, until it has been shown. */
  revealed = $state<{ type: RevealedType; name: string } | null>(null)

  reveal(type: RevealedType, name: string) {
    this.tab = type === 'temperature' ? 'temperatures' : 'curves'
    // A new object each time, so revealing the same item again shows it again.
    const shown = { type, name }
    this.revealed = shown
    // Forgotten once shown, so the item is not shown again when it is next
    // drawn, such as on coming back to its tab.
    setTimeout(() => {
      if (this.revealed === shown) this.revealed = null
    }, REVEAL_MS)
  }
}

export const navigation = new Navigation()

/** An attachment (`{@attach revealAs('fan', name)}`) that scrolls to the
 * element and highlights it when `navigation.reveal` names it. */
export function revealAs(type: RevealedType, name: string) {
  return (node: HTMLElement) => {
    const revealed = navigation.revealed
    if (!revealed || revealed.type !== type || revealed.name !== name) return
    // After the tab has switched and the element is laid out.
    const frame = requestAnimationFrame(() => node.scrollIntoView({ block: 'center', behavior: 'smooth' }))
    node.classList.add('revealed')
    const timer = setTimeout(() => node.classList.remove('revealed'), HIGHLIGHT_MS)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      node.classList.remove('revealed')
    }
  }
}
