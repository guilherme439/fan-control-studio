<script lang="ts">
  // The fan outputs (fan-control's Controls): which curve sets each one's
  // speed. Fans are linked to curves here, and only here.

  import { curveColors } from '../lib/curveColors.svelte'
  import { deviceOf, groupByDevice, shortName } from '../lib/hardware'
  import { tick } from 'svelte'
  import { BEHAVIOR_LABELS, addControl, behaviors, emptyConfig, moveControl, newBehavior, removeNode, uniqueName } from '../lib/model'
  import { revealAs } from '../lib/reveal.svelte'
  import { studio } from '../lib/studio.svelte'
  import type { Control } from '../lib/types'
  import { issuesFor } from '../lib/validate'
  import ColorDot from './ColorDot.svelte'
  import Icon from './Icon.svelte'
  import Menu, { type MenuEntry } from './Menu.svelte'
  import NameField from './NameField.svelte'
  import Switch from './Switch.svelte'

  const config = $derived(studio.config ?? emptyConfig())
  const curves = $derived(behaviors(config))
  const outputs = $derived(studio.hardware?.Control ?? [])
  const unused = $derived(outputs.filter((o) => !config.Control.some((c) => c.id === o.id)))

  const addMenu: MenuEntry[] = $derived(
    groupByDevice(unused).flatMap((group) => [
      { heading: group.label },
      ...group.items.map((o) => ({
        label: shortName(o),
        onclick: () => studio.edit((c) => addControl(c, o)),
      })),
    ]),
  )

  /** The list's entry for making a new curve, rather than picking one. */
  const NEW_CURVE = '\u0000new-curve'

  function setInput(index: number, value: string) {
    if (value === NEW_CURVE) return newCurveFor(index)
    studio.edit((c) => {
      const control = c.Control[index]
      if (!value) delete control.input
      else {
        // Picking a curve for a fan that was off means wanting it on.
        if (!control.input) control.active = true
        control.input = value
      }
    })
  }

  /** A new curve, named after the fan, which the fan then uses. */
  function newCurveFor(index: number) {
    let name = ''
    studio.edit((c) => {
      const control = c.Control[index]
      name = uniqueName(c, `${control.name} curve`)
      c.Graph.push(newBehavior('Graph', name) as (typeof c.Graph)[number])
      control.input = name
      control.active = true
    })
    studio.reveal('curve', name)
  }

  function setOutput(index: number, id: string) {
    studio.edit((c) => {
      if (id) c.Control[index].id = id
      else delete c.Control[index].id
    })
  }

  function outputLabel(control: Control): string {
    const output = outputs.find((o) => o.id === control.id)
    if (!output) return control.id ? (studio.hardware ? 'Not on this computer' : control.id) : 'No output'
    return `${shortName(output)} · ${deviceOf(output)}`
  }

  /** How many rows of dots each drag handle shows. */
  const GRIP_ROWS = 6

  /** The space between two cards, as the list's CSS sets it. */
  const CARD_GAP = 8

  /** A fan card being dragged to another place in the list. */
  interface Drag {
    from: number
    /** Where it lands if dropped now. */
    to: number
    startY: number
    /** How far the card has followed the pointer. */
    offset: number
    /** Each card's place when the drag began, from the top of the list. */
    slots: { top: number; height: number }[]
  }

  let list = $state<HTMLUListElement>()
  let drag = $state<Drag | null>(null)

  function startMove(e: PointerEvent, index: number) {
    if (e.button !== 0 || !list) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    const listTop = list.getBoundingClientRect().top
    const cards = [...list.querySelectorAll<HTMLElement>(':scope > .fan')]
    const slots = cards.map((card) => {
      const box = card.getBoundingClientRect()
      return { top: box.top - listTop, height: box.height }
    })
    drag = { from: index, to: index, startY: e.clientY, offset: 0, slots }
  }

  /** Lands the card after every other card whose middle is above the dragged card's middle. */
  function followPointer(e: PointerEvent) {
    if (!drag) return
    const { from, slots } = drag
    const offset = e.clientY - drag.startY
    const middle = slots[from].top + slots[from].height / 2 + offset
    drag.offset = offset
    drag.to = slots.filter((slot, i) => i !== from && slot.top + slot.height / 2 < middle).length
  }

  function endMove() {
    if (!drag) return
    const { from, to } = drag
    drag = null
    if (to !== from) studio.edit((c) => moveControl(c, from, to))
  }

  /** How far a card is pushed aside to open the dragged card's landing place. */
  function shiftOf(index: number): number {
    if (!drag || index === drag.from) return 0
    const { from, to, slots } = drag
    const room = slots[from].height + CARD_GAP
    if (from < to && index > from && index <= to) return -room
    if (to < from && index >= to && index < from) return room
    return 0
  }

  /** Where the dragged card lands, outlined while it is dragged. */
  const landing = $derived.by(() => {
    if (!drag) return null
    const { from, to, slots } = drag
    const top = to > from ? slots[to].top + slots[to].height - slots[from].height : slots[to].top
    return { top, height: slots[from].height }
  })

  /** The arrow keys move a fan one place up or down. */
  async function moveByKey(e: KeyboardEvent, index: number) {
    const to = e.key === 'ArrowUp' ? index - 1 : e.key === 'ArrowDown' ? index + 1 : null
    if (to === null || to < 0 || to >= config.Control.length) return
    e.preventDefault()
    studio.edit((c) => moveControl(c, index, to))
    await tick()
    list?.querySelectorAll<HTMLElement>('.grip:not([tabindex="-1"])')[to]?.focus()
  }

  function remove(index: number) {
    const name = config.Control[index].name
    studio.edit((c) => removeNode(c, { kind: 'Control', index }))
    studio.toast('info', `Removed "${name}". fan-control will leave that fan alone.`, { label: 'Undo', run: () => studio.undo() })
  }
</script>

{#snippet handle(index: number, first: boolean)}
  <!-- Two per card, one in each side margin. Only the first shows its dots and takes the keyboard. -->
  <button
    class="grip"
    aria-label="Move {config.Control[index].name}"
    aria-hidden={first ? undefined : 'true'}
    tabindex={first ? undefined : -1}
    title="Drag to reorder"
    onpointerdown={(e) => startMove(e, index)}
    onpointermove={followPointer}
    onpointerup={endMove}
    onpointercancel={endMove}
    onkeydown={(e) => moveByKey(e, index)}
  >
    {#if first}
      <svg width="8" height={GRIP_ROWS * 5} viewBox="0 0 8 {GRIP_ROWS * 5}" fill="currentColor" aria-hidden="true">
        {#each { length: GRIP_ROWS } as _, row (row)}
          <circle cx="1.5" cy={row * 5 + 2.5} r="1.3" />
          <circle cx="6.5" cy={row * 5 + 2.5} r="1.3" />
        {/each}
      </svg>
    {/if}
  </button>
{/snippet}

<section class="panel">
  <div class="head">
    <h2 class="panel-title">Fans <span class="count">{config.Control.length}</span></h2>
    <Menu
      label={unused.length ? 'Add a fan output' : outputs.length ? 'Every fan output is already listed' : 'fan-control has not listed any fan outputs yet'}
      icon="plus"
      small
      disabled={unused.length === 0}
      items={addMenu}
    />
  </div>

  {#if config.Control.length === 0}
    <p class="empty muted">
      {#if outputs.length}No fans in this configuration. Add the fan outputs you want fan-control to drive.{:else}No fans yet. Read the hardware list from fan-control to add your fan outputs.{/if}
    </p>
  {/if}

  <ul class="fans" class:dragging={drag !== null} bind:this={list}>
    {#if landing}
      <li class="landing" aria-hidden="true" style:top="{landing.top}px" style:height="{landing.height}px"></li>
    {/if}
    {#each config.Control as control, index (index)}
      {@const color = control.input ? curveColors.colorOf(control.input) : undefined}
      {@const issues = issuesFor(studio.issues, 'Control', index)}
      {@const lifted = drag?.from === index}
      <li
        class="fan"
        class:off={!control.active}
        class:lifted
        style:transform={drag ? `translateY(${lifted ? drag.offset : shiftOf(index)}px)` : undefined}
        {@attach revealAs('fan', control.name)}
      >
        {@render handle(index, true)}
        <div class="body">
          <div class="top">
            {#if color && control.input}
              <ColorDot curve={control.input} {color} />
            {:else}
              <span class="dot" style:border="1.5px solid var(--border-strong)" title="No curve: fan-control leaves this fan alone"></span>
            {/if}
            <NameField value={control.name} nodeRef={{ kind: 'Control', index }} label="Fan name" />
            <Switch
              checked={control.active}
              label={control.active ? 'fan-control drives this fan' : 'fan-control leaves this fan alone'}
              onchange={(v) => studio.edit((c) => (c.Control[index].active = v))}
            />
            <Menu
              label="Fan actions"
              small
              items={[{ label: 'Remove', icon: 'trash', danger: true, onclick: () => remove(index) }]}
            />
          </div>
          <label class="line">
            <span class="label">Curve</span>
            <select class="field" value={control.input ?? ''} onchange={(e) => setInput(index, e.currentTarget.value)}>
              <option value="">None (left alone)</option>
              {#if control.input && !curves.some((b) => b.item.name === control.input)}
                <option value={control.input}>{control.input} (missing)</option>
              {/if}
              {#each curves as b (b.item.name)}
                <option value={b.item.name}>{b.item.name} · {BEHAVIOR_LABELS[b.ref.kind as keyof typeof BEHAVIOR_LABELS]}</option>
              {/each}
              <option value={NEW_CURVE}>{curves.length ? '+ New curve…' : '+ New curve for this fan'}</option>
            </select>
          </label>
          <label class="line">
            <span class="label">Output</span>
            <select class="field output" value={control.id ?? ''} title={outputLabel(control)} onchange={(e) => setOutput(index, e.currentTarget.value)}>
              {#if !control.id}<option value="">None</option>{/if}
              {#if control.id && !outputs.some((o) => o.id === control.id)}
                <option value={control.id}>{studio.hardware ? `Not on this computer (${control.id})` : control.id}</option>
              {/if}
              {#each groupByDevice(outputs) as group (group.label)}
                <optgroup label={group.label}>
                  {#each group.items as o (o.id)}
                    {@const user = config.Control.find((c, i) => i !== index && c.id === o.id)}
                    <option value={o.id}>{shortName(o)}{user ? `  (also ${user.name})` : ''}</option>
                  {/each}
                </optgroup>
              {/each}
            </select>
          </label>
          {#each issues as issue, i (i)}
            <div class="issue {issue.severity}"><Icon name={issue.severity === 'error' ? 'error' : 'warning'} size={14} /><span>{issue.message}</span></div>
          {/each}
        </div>
        {@render handle(index, false)}
      </li>
    {/each}
  </ul>

  {#if unused.length}
    <h3 class="panel-title unused-title">Not in this configuration <span class="count">{unused.length}</span></h3>
    <ul>
      {#each unused as output (output.id)}
        <li class="unused">
          <span class="dot"></span>
          <span class="unused-name">{shortName(output)}</span>
          <span class="unused-device">{deviceOf(output)}</span>
          <button class="btn small ghost" onclick={() => studio.edit((c) => addControl(c, output))}><Icon name="plus" size={14} /> Add</button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  ul {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  /* The card's side padding holds its two drag handles, so it stays 12px on each side. */
  .fan {
    position: relative;
    display: grid;
    grid-template-columns: 12px minmax(0, 1fr) 12px;
    padding: 10px 0;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .fans {
    position: relative;
  }
  /* While a card is dragged, the others slide aside to open its landing place. */
  .fans.dragging .fan:not(.lifted) {
    transition: transform 150ms ease-out;
  }
  .fan.lifted {
    z-index: 2;
    border-color: var(--accent);
    box-shadow: var(--shadow);
  }
  .landing {
    position: absolute;
    left: 0;
    right: 0;
    border: 1.5px dashed var(--accent);
    border-radius: var(--radius);
    background: var(--accent-soft);
  }
  /* Each handle fills its side padding, top to bottom, the card's padding included. */
  .grip {
    display: flex;
    align-items: center;
    justify-content: center;
    margin: -10px 0;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--muted);
    cursor: grab;
    opacity: 0.5;
    touch-action: none;
  }
  .grip:first-child {
    border-radius: calc(var(--radius) - 1px) 0 0 calc(var(--radius) - 1px);
  }
  .grip:last-child {
    border-radius: 0 calc(var(--radius) - 1px) calc(var(--radius) - 1px) 0;
  }
  .fan:hover .grip,
  .fan.lifted .grip,
  .grip:focus-visible {
    opacity: 1;
  }
  .fan.lifted .grip {
    cursor: grabbing;
  }
  .fan.off .top :global(.name) {
    color: var(--muted);
  }
  .top {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  /* The fan's ⋮ button reaches into the right padding, above the handle there, so
     its dots line up with the content's right edge, where the lists end. */
  .top :global(.menu) {
    position: relative;
    margin-right: -12px;
  }
  .line {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .line .label {
    width: 52px;
    flex: none;
    padding-left: 17px;
  }
  .line select {
    flex: 1;
    height: 28px;
    font-size: 13px;
  }
  .output {
    color: var(--text-2);
    font-size: 13px;
  }
  .issue {
    margin-left: 17px;
  }
  .empty {
    margin: 0;
    font-size: 13px;
  }
  .unused-title {
    margin-top: 6px;
  }
  .unused {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 6px 4px 12px;
    border: 1px dashed var(--border);
    border-radius: var(--radius);
    color: var(--muted);
    font-size: 13px;
  }
  .unused .dot {
    border: 1.5px solid var(--border);
  }
  .unused-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .unused-device {
    flex: none;
    font-size: 12px;
  }
</style>
