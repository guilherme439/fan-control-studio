<script lang="ts">
  import { tick } from 'svelte'
  import { curveColors } from '../lib/curveColors.svelte'
  import { curveOrder } from '../lib/curveOrder.svelte'
  import { addBehavior, behaviors } from '../lib/model'
  import { studio } from '../lib/studio.svelte'
  import type { BehaviorKind } from '../lib/types'
  import { view } from '../lib/view.svelte'
  import CurveCard, { type CardMover } from './CurveCard.svelte'
  import Icon from './Icon.svelte'
  import Menu, { type MenuEntry } from './Menu.svelte'

  const list = $derived(studio.config ? curveOrder.arrange(studio.editorKey, behaviors(studio.config), (b) => b.item.name) : [])

  const KINDS: { kind: BehaviorKind; label: string; hint: string }[] = [
    { kind: 'Graph', label: 'Curve', hint: 'any number of points' },
    { kind: 'Linear', label: 'Linear', hint: 'a straight line' },
    { kind: 'Target', label: 'Two-speed', hint: 'idle and load' },
    { kind: 'Flat', label: 'Fixed speed', hint: 'always the same' },
  ]

  const addMenu: MenuEntry[] = KINDS.map((k) => ({
    label: k.label,
    hint: k.hint,
    icon: 'curve',
    onclick: () => studio.edit((c) => void addBehavior(c, k.kind)),
  }))

  // Cards keep the size chosen in the view options, whatever the window's
  // size: a wider window fits more of them, never smaller ones. The cards
  // and their heading take only the width the cards need, so a few cards
  // and the New curve button stay together.
  const GAP = 14
  let available = $state(0)
  const cardWidth = $derived(available ? Math.min(view.cardWidth, available) : view.cardWidth)
  const columns = $derived(
    Math.max(1, Math.min(list.length, Math.floor(((available || cardWidth * 2) + GAP) / (cardWidth + GAP)))),
  )
  const blockWidth = $derived(list.length ? columns * cardWidth + (columns - 1) * GAP : null)

  /** A card's place in the grid, from the grid's top-left corner. */
  interface Slot {
    left: number
    top: number
    width: number
    height: number
  }

  /** A curve card being dragged to another place in the grid. */
  interface Drag {
    from: number
    /** Where it lands if dropped now. */
    to: number
    startX: number
    startY: number
    /** How far the card has followed the pointer. */
    dx: number
    dy: number
    /** Each card's place when the drag began. */
    slots: Slot[]
  }

  let grid = $state<HTMLDivElement>()
  let drag = $state<Drag | null>(null)

  function moverFor(index: number): CardMover {
    return {
      start: (e) => startMove(e, index),
      follow: followPointer,
      end: endMove,
      step: (by) => void stepMove(index, by),
    }
  }

  function startMove(e: PointerEvent, index: number) {
    if (e.button !== 0 || !grid) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    const origin = grid.getBoundingClientRect()
    const slots = [...grid.querySelectorAll<HTMLElement>(':scope > .slot')].map((card) => {
      const box = card.getBoundingClientRect()
      return { left: box.left - origin.left, top: box.top - origin.top, width: box.width, height: box.height }
    })
    drag = { from: index, to: index, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0, slots }
  }

  /** Lands the card on the place whose middle is nearest the dragged card's middle. */
  function followPointer(e: PointerEvent) {
    if (!drag) return
    const { from, slots } = drag
    drag.dx = e.clientX - drag.startX
    drag.dy = e.clientY - drag.startY
    const x = middleX(slots[from]) + drag.dx
    const y = middleY(slots[from]) + drag.dy
    const distances = slots.map((slot) => Math.hypot(middleX(slot) - x, middleY(slot) - y))
    drag.to = distances.indexOf(Math.min(...distances))
  }

  function endMove() {
    if (!drag) return
    const { from, to } = drag
    drag = null
    if (to !== from) reorder(from, to)
  }

  async function stepMove(index: number, by: -1 | 1) {
    const to = index + by
    if (to < 0 || to >= list.length) return
    reorder(index, to)
    await tick()
    grid?.querySelectorAll<HTMLElement>('.grip')[to]?.focus()
  }

  function reorder(from: number, to: number) {
    const names = list.map((b) => b.item.name)
    const [moved] = names.splice(from, 1)
    names.splice(to, 0, moved)
    curveOrder.set(studio.editorKey, names)
  }

  /** Where a card sits while another is dragged: moved one place along to
   * open the dragged card's landing place, or where it is. */
  function offsetOf(index: number): { x: number; y: number } {
    if (!drag) return { x: 0, y: 0 }
    const { from, to, slots } = drag
    if (index === from) return { x: drag.dx, y: drag.dy }
    const along = from < to && index > from && index <= to ? -1 : to < from && index >= to && index < from ? 1 : 0
    const target = slots[index + along]
    return { x: target.left - slots[index].left, y: target.top - slots[index].top }
  }

  function middleX(slot: Slot): number {
    return slot.left + slot.width / 2
  }

  function middleY(slot: Slot): number {
    return slot.top + slot.height / 2
  }
</script>

<section class="curves" bind:clientWidth={available}>
  <div class="block" style:width={blockWidth === null ? null : `${blockWidth}px`}>
    <div class="head">
      <h2 class="panel-title">Curves <span class="count">{list.length}</span></h2>
      <Menu label="New curve" text="New curve" icon="plus" variant="plain" small items={addMenu} />
    </div>

    {#if list.length === 0}
      <div class="empty">
        <Icon name="curve" size={40} stroke={1.4} />
        <h3>No curves yet</h3>
        <p class="muted">A curve sets a fan's speed from a temperature. Make one and pick the temperature it follows, then choose it for your fans in the fan list.</p>
        <button class="btn primary" onclick={() => studio.edit((c) => void addBehavior(c, 'Graph'))}>
          <Icon name="plus" /> New curve
        </button>
      </div>
    {:else}
      <div
        class="grid"
        class:dragging={drag !== null}
        style:grid-template-columns="repeat({columns}, {cardWidth}px)"
        style:gap="{GAP}px"
        bind:this={grid}
      >
        {#if drag}
          {@const landing = drag.slots[drag.to]}
          <div
            class="landing"
            aria-hidden="true"
            style:left="{landing.left}px"
            style:top="{landing.top}px"
            style:width="{landing.width}px"
            style:height="{landing.height}px"
          ></div>
        {/if}
        {#each list as b, index (`${b.ref.kind}:${b.ref.index}`)}
          {@const offset = offsetOf(index)}
          <div
            class="slot"
            class:lifted={drag?.from === index}
            style:transform={drag ? `translate(${offset.x}px, ${offset.y}px)` : undefined}
          >
            <CurveCard
              nodeRef={b.ref}
              item={b.item}
              color={curveColors.colorOf(b.item.name) ?? 'var(--muted)'}
              mover={moverFor(index)}
            />
          </div>
        {/each}
      </div>
    {/if}
  </div>
</section>

<style>
  .block {
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-width: 100%;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .grid {
    position: relative;
    display: grid;
  }
  .slot {
    display: flex;
    min-width: 0;
  }
  .slot > :global(.card) {
    flex: 1;
  }
  /* While a card is dragged, the others slide along to open its landing place. */
  .grid.dragging .slot:not(.lifted) {
    transition: transform 150ms ease-out;
  }
  .slot.lifted {
    position: relative;
    z-index: 2;
  }
  .slot.lifted > :global(.card) {
    border-color: var(--accent);
    box-shadow: var(--shadow);
  }
  .landing {
    position: absolute;
    border: 1.5px dashed var(--accent);
    border-radius: var(--radius);
    background: var(--accent-soft);
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 56px 24px;
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius);
    color: var(--muted);
    text-align: center;
  }
  .empty h3 {
    margin: 6px 0 0;
    color: var(--text);
    font-size: 16px;
  }
  .empty p {
    max-width: 420px;
    margin: 0 0 8px;
  }
</style>
