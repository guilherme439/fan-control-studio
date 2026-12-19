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

  let list = $state<HTMLUListElement>()
  /** The fan being dragged to another place, by its place in the list. */
  let moving = $state<number | null>(null)

  function startMove(e: PointerEvent, index: number) {
    if (e.button !== 0) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    moving = index
    studio.beginGesture()
  }

  /** Puts the dragged fan after every other fan whose middle is above the pointer. */
  function followPointer(e: PointerEvent) {
    if (moving === null || !list || !studio.config) return
    const cards = [...list.children] as HTMLElement[]
    const to = cards.filter((card, i) => i !== moving && e.clientY > middleOf(card)).length
    if (to === moving) return
    moveControl(studio.config, moving, to)
    moving = to
  }

  function endMove() {
    if (moving === null) return
    moving = null
    studio.endGesture()
  }

  function middleOf(card: HTMLElement): number {
    const box = card.getBoundingClientRect()
    return box.top + box.height / 2
  }

  /** The arrow keys move a fan one place up or down. */
  async function moveByKey(e: KeyboardEvent, index: number) {
    const to = e.key === 'ArrowUp' ? index - 1 : e.key === 'ArrowDown' ? index + 1 : null
    if (to === null || to < 0 || to >= config.Control.length) return
    e.preventDefault()
    studio.edit((c) => moveControl(c, index, to))
    await tick()
    list?.querySelectorAll<HTMLElement>('.grip')[to]?.focus()
  }

  function remove(index: number) {
    const name = config.Control[index].name
    studio.edit((c) => removeNode(c, { kind: 'Control', index }))
    studio.toast('info', `Removed "${name}". fan-control will leave that fan alone.`, { label: 'Undo', run: () => studio.undo() })
  }
</script>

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

  <ul bind:this={list}>
    {#each config.Control as control, index (index)}
      {@const color = control.input ? curveColors.colorOf(control.input) : undefined}
      {@const issues = issuesFor(studio.issues, 'Control', index)}
      <li class="fan" class:off={!control.active} class:moving={moving === index} {@attach revealAs('fan', control.name)}>
        <div class="top">
          <button
            class="grip"
            aria-label="Move {control.name}"
            title="Drag to reorder"
            onpointerdown={(e) => startMove(e, index)}
            onpointermove={followPointer}
            onpointerup={endMove}
            onpointercancel={endMove}
            onkeydown={(e) => moveByKey(e, index)}
          >
            <Icon name="grip" size={14} stroke={2.6} />
          </button>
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
  .fan {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px 10px 18px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }
  .fan.moving {
    border-color: var(--accent);
    box-shadow: var(--shadow);
  }
  /* The handle sits in the card's left margin, seen when the card is hovered. */
  .grip {
    position: absolute;
    top: 10px;
    left: 2px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 28px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--muted);
    cursor: grab;
    opacity: 0;
    touch-action: none;
  }
  .fan:hover .grip,
  .fan.moving .grip,
  .grip:focus-visible {
    opacity: 1;
  }
  .fan.moving .grip {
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
