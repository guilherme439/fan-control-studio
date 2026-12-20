<script lang="ts">
  // Every curve, as cards in a grid the person can reorder.

  import { tick } from 'svelte'
  import { cardSize } from '../../preferences/cardSize.svelte'
  import { curveColors } from '../../preferences/curveColors.svelte'
  import { curveOrder } from '../../preferences/curveOrder.svelte'
  import type { CurveShape } from '../../studio/config'
  import { addCurve } from '../../studio/curves'
  import { CURVE_SHAPES } from '../../studio/labels'
  import { studio } from '../../studio/studio.svelte'
  import Icon from '../controls/Icon.svelte'
  import Menu, { type MenuEntry } from '../controls/Menu.svelte'
  import CurveCard, { type CardMover } from './CurveCard.svelte'
  import { GridDrag } from './gridDrag.svelte'

  /** The space between two cards. */
  const GAP = 14
  const SHAPES: CurveShape[] = ['points', 'line', 'twoSpeed', 'fixed']

  /** The curves in the order chosen, each with its place in the configuration. */
  const list = $derived.by(() => {
    const curves = (studio.config?.curves ?? []).map((curve, index) => ({ curve, index }))
    return curveOrder.arrange(studio.configName, curves, (entry) => entry.curve.name)
  })

  const addMenu: MenuEntry[] = SHAPES.map((shape) => ({
    label: CURVE_SHAPES[shape].label,
    hint: CURVE_SHAPES[shape].hint,
    icon: 'curve',
    onclick: () => studio.edit((config) => void addCurve(config, shape)),
  }))

  // Cards keep the size chosen in the view options, whatever the window's
  // size: a wider window fits more of them, never smaller ones. The cards and
  // their heading take only the width the cards need, so a few cards and the
  // New curve button stay together.
  let available = $state(0)
  const cardWidth = $derived(available ? Math.min(cardSize.width, available) : cardSize.width)
  const columns = $derived(
    Math.max(1, Math.min(list.length, Math.floor(((available || cardWidth * 2) + GAP) / (cardWidth + GAP)))),
  )
  const blockWidth = $derived(list.length ? columns * cardWidth + (columns - 1) * GAP : null)

  let grid = $state<HTMLDivElement>()
  const drag = new GridDrag(reorder)

  function moverFor(place: number): CardMover {
    return {
      start: (e) => grid && drag.start(e, place, [...grid.querySelectorAll<HTMLElement>(':scope > .slot')], grid),
      follow: (e) => drag.follow(e),
      end: () => drag.end(),
      step: (by) => void step(place, by),
    }
  }

  /** Moves a card one place along, keeping the keyboard on its handle. */
  async function step(place: number, by: -1 | 1) {
    const to = place + by
    if (to < 0 || to >= list.length) return
    reorder(place, to)
    await tick()
    grid?.querySelectorAll<HTMLElement>('.grip')[to]?.focus()
  }

  function reorder(from: number, to: number) {
    const names = list.map((entry) => entry.curve.name)
    const [moved] = names.splice(from, 1)
    names.splice(to, 0, moved)
    curveOrder.set(studio.configName, names)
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
        <button class="btn primary" onclick={() => studio.edit((config) => void addCurve(config, 'points'))}>
          <Icon name="plus" /> New curve
        </button>
      </div>
    {:else}
      <div
        class="grid"
        class:dragging={drag.current !== null}
        style:grid-template-columns="repeat({columns}, {cardWidth}px)"
        style:gap="{GAP}px"
        bind:this={grid}
      >
        {#if drag.landing}
          {@const landing = drag.landing}
          <div
            class="landing"
            aria-hidden="true"
            style:left="{landing.left}px"
            style:top="{landing.top}px"
            style:width="{landing.width}px"
            style:height="{landing.height}px"
          ></div>
        {/if}
        {#each list as entry, place (entry.index)}
          {@const offset = drag.offsetOf(place)}
          <div
            class="slot"
            class:lifted={drag.current?.from === place}
            style:transform={drag.current ? `translate(${offset.x}px, ${offset.y}px)` : undefined}
          >
            <CurveCard
              curve={entry.curve}
              index={entry.index}
              color={curveColors.colorOf(entry.curve.name) ?? 'var(--muted)'}
              mover={moverFor(place)}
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
