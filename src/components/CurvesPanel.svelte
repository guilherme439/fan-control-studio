<script lang="ts">
  import { curveColors } from '../lib/curveColors.svelte'
  import { addBehavior, behaviors } from '../lib/model'
  import { studio } from '../lib/studio.svelte'
  import type { BehaviorKind } from '../lib/types'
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
</script>

<section class="curves">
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
    <div class="grid">
      {#each list as b (`${b.ref.kind}:${b.ref.index}`)}
        <CurveCard nodeRef={b.ref} item={b.item} color={curveColors.colorOf(b.item.name) ?? 'var(--muted)'} />
      {/each}
    </div>
  {/if}
</section>

<style>
  .curves {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .grid {
    display: grid;
    /* As many columns as fit, none narrower than a card can be. auto-fill
       keeps the empty columns, so one or two cards do not stretch across
       the whole width. */
    grid-template-columns: repeat(auto-fill, minmax(330px, 1fr));
    gap: 14px;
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
