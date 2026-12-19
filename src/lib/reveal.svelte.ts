// Scrolling to an item and highlighting it, when something asks to show it
// (studio.reveal): a fan picked from a curve's list, a curve just created.

import { studio } from './studio.svelte'

/** An attachment (`{@attach revealAs('fan', name)}`) that brings the
 * element into view when `studio.reveal(type, name)` names it. */
export function revealAs(type: 'fan' | 'curve' | 'temperature', name: string) {
  return (node: HTMLElement) => {
    const r = studio.revealed
    if (!r || r.type !== type || r.name !== name) return
    // After the tab has switched and the element is laid out.
    const frame = requestAnimationFrame(() => node.scrollIntoView({ block: 'center', behavior: 'smooth' }))
    node.classList.add('revealed')
    const timer = setTimeout(() => node.classList.remove('revealed'), 1600)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      node.classList.remove('revealed')
    }
  }
}
