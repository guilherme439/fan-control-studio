// Hover text, drawn small and in the app's colors in place of the system's
// tooltip. Every element's `title` shows this way. An element marked
// `data-tip-overflow` shows its title only while its text is cut off, as a
// long name in a narrow field is.

const DELAY_MS = 450
const GAP = 6
const MARGIN = 8

export function installTooltips(): void {
  const tip = document.createElement('div')
  tip.className = 'tooltip'
  tip.setAttribute('role', 'tooltip')
  document.body.append(tip)

  let target: HTMLElement | null = null
  let timer = 0

  function hide() {
    window.clearTimeout(timer)
    tip.classList.remove('shown')
    if (target && !target.hasAttribute('title') && target.dataset.title !== undefined) target.title = target.dataset.title
    if (target) delete target.dataset.title
    target = null
  }

  function show(element: HTMLElement) {
    tip.textContent = element.dataset.title ?? ''
    const anchor = element.getBoundingClientRect()
    const size = tip.getBoundingClientRect()
    const fitsBelow = anchor.bottom + GAP + size.height <= window.innerHeight - MARGIN
    const left = anchor.left + anchor.width / 2 - size.width / 2
    tip.style.left = `${clamp(left, MARGIN, window.innerWidth - size.width - MARGIN)}px`
    tip.style.top = `${fitsBelow ? anchor.bottom + GAP : anchor.top - GAP - size.height}px`
    tip.classList.add('shown')
  }

  document.addEventListener('pointerover', (e) => {
    const element = (e.target as Element).closest<HTMLElement>('[title], [data-title]')
    if (element === target) return
    hide()
    if (!element?.title || isWhole(element)) return
    target = element
    element.dataset.title = element.title
    // Without its title, the element no longer brings up the system's tooltip.
    element.removeAttribute('title')
    timer = window.setTimeout(() => show(element), DELAY_MS)
  })
  document.addEventListener('pointerout', (e) => {
    if (!e.relatedTarget) hide()
  })
  document.addEventListener('pointerdown', hide, true)
  document.addEventListener('scroll', hide, true)
  window.addEventListener('blur', hide)
}

/** Whether an element that shows its title only when cut off is shown whole. */
function isWhole(element: HTMLElement): boolean {
  return element.dataset.tipOverflow !== undefined && element.scrollWidth <= element.clientWidth
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}
