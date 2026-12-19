<script lang="ts">
  import { curveColors } from '../lib/curveColors.svelte'
  import { addBehavior, behaviors } from '../lib/model'
  import { studio } from '../lib/studio.svelte'
  import type { BehaviorKind } from '../lib/types'
  import { view } from '../lib/view.svelte'
  import CurveCard from './CurveCard.svelte'
  import Icon from './Icon.svelte'
  import Menu, { type MenuEntry } from './Menu.svelte'

  const list = $derived(studio.config ? behaviors(studio.config) : [])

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
      <div class="grid" style:grid-template-columns="repeat({columns}, {cardWidth}px)" style:gap="{GAP}px">
        {#each list as b (`${b.ref.kind}:${b.ref.index}`)}
          <CurveCard nodeRef={b.ref} item={b.item} color={curveColors.colorOf(b.item.name) ?? 'var(--muted)'} />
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
    display: grid;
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
