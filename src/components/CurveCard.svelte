<script lang="ts" module>
  /** What the card's drag handle reports to the list that moves it. */
  export interface CardMover {
    start(e: PointerEvent): void
    follow(e: PointerEvent): void
    end(): void
    /** Moves the card by one place, for the arrow keys. */
    step(by: -1 | 1): void
  }
</script>

<script lang="ts">
  // One curve: its chart, the temperature it follows, and (in small print)
  // the fans that use it. Fans are linked to curves in the fan list.

  import { describeTarget } from '../lib/evaluate'
  import { BEHAVIOR_LABELS, convertLinearToGraph, duplicateBehavior, emptyConfig, removeNode, type NodeRef } from '../lib/model'
  import { revealAs } from '../lib/reveal.svelte'
  import { studio } from '../lib/studio.svelte'
  import type { Behavior, BehaviorKind, Flat, Graph, Linear, Target } from '../lib/types'
  import { issuesFor } from '../lib/validate'
  import ColorDot from './ColorDot.svelte'
  import CurveChart from './CurveChart.svelte'
  import Icon from './Icon.svelte'
  import Menu, { type MenuEntry } from './Menu.svelte'
  import NameField from './NameField.svelte'
  import NumberField from './NumberField.svelte'
  import Popover from './Popover.svelte'
  import TemperaturePicker from './TemperaturePicker.svelte'

  let { nodeRef, item, color, mover }: { nodeRef: NodeRef; item: Behavior; color: string; mover: CardMover } = $props()

  /** How many columns of dots the drag handle shows: the fan cards' handle, lying down. */
  const GRIP_COLUMNS = 6

  const STEPS: Record<string, -1 | 1> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }

  const kind = $derived(nodeRef.kind as BehaviorKind)
  let selected = $state<number | null>(null)

  const config = $derived(studio.config ?? emptyConfig())
  const users = $derived(config.Control.filter((c) => c.input === item.name))
  const issues = $derived(issuesFor(studio.issues, nodeRef.kind, nodeRef.index))

  const graph = $derived(kind === 'Graph' ? (item as Graph) : null)
  const linear = $derived(kind === 'Linear' ? (item as Linear) : null)
  const target = $derived(kind === 'Target' ? (item as Target) : null)
  const flat = $derived(kind === 'Flat' ? (item as Flat) : null)
  const point = $derived(graph && selected !== null ? graph.coord[selected] : null)

  let usersAnchor = $state<HTMLButtonElement>()
  let usersOpen = $state(false)

  /** "Used by CPU fan, Rear fan and 2 more". */
  const usedBy = $derived.by(() => {
    if (users.length === 0) return 'Not used by any fan'
    const names = users.map((c) => c.name)
    if (names.length <= 2) return `Used by ${names.join(' and ')}`
    return `Used by ${names[0]}, ${names[1]} and ${names.length - 2} more`
  })

  const menu: MenuEntry[] = $derived([
    { label: 'Duplicate', icon: 'copy', onclick: () => studio.edit((c) => duplicateBehavior(c, nodeRef)) },
    ...(kind === 'Linear'
      ? [
          {
            label: 'Turn into a curve with points',
            icon: 'curve' as const,
            hint: 'same shape',
            onclick: () => studio.edit((c) => convertLinearToGraph(c, nodeRef.index)),
          },
        ]
      : []),
    'separator',
    { label: 'Delete', icon: 'trash', danger: true, onclick: remove },
  ])

  function remove() {
    const name = item.name
    studio.edit((c) => removeNode(c, nodeRef))
    studio.toast('info', `Deleted "${name}".`, { label: 'Undo', run: () => studio.undo() })
  }

  function addPoint() {
    if (!graph) return
    // In the middle of the widest gap, on the curve.
    const sorted = [...graph.coord].sort((a, b) => a.temp - b.temp)
    let temp = 50
    let percent = 50
    if (sorted.length === 1) {
      temp = sorted[0].temp >= 50 ? Math.max(0, sorted[0].temp - 20) : sorted[0].temp + 20
      percent = sorted[0].percent
    } else if (sorted.length > 1) {
      let best = 0
      for (let i = 0; i < sorted.length - 1; i++) {
        if (sorted[i + 1].temp - sorted[i].temp > sorted[best + 1].temp - sorted[best].temp) best = i
      }
      const [a, b] = [sorted[best], sorted[best + 1]]
      if (b.temp - a.temp < 2) return studio.toast('info', 'There is no room for another point; drag the points apart first.')
      temp = Math.round((a.temp + b.temp) / 2)
      percent = Math.round((a.percent + b.percent) / 2)
    }
    studio.edit(() => {
      graph.coord.push({ temp, percent })
      graph.coord.sort((a, b) => a.temp - b.temp)
    })
    selected = graph.coord.findIndex((c) => c.temp === temp)
  }

  function removePoint() {
    if (!graph || selected === null || graph.coord.length <= 1) return
    const index = selected
    studio.edit(() => graph.coord.splice(index, 1))
    selected = null
  }

  function setPoint(field: 'temp' | 'percent', v: number) {
    if (!graph || selected === null) return
    const index = selected
    if (field === 'temp' && graph.coord.some((c, i) => i !== index && c.temp === v)) {
      return studio.toast('error', `There is already a point at ${v} °C.`)
    }
    studio.edit(() => {
      graph.coord[index][field] = v
      graph.coord.sort((a, b) => a.temp - b.temp)
    })
    selected = graph.coord.findIndex((c) => c[field] === v)
  }

  function showFan(name: string) {
    usersOpen = false
    studio.reveal('fan', name)
  }
</script>

<article class="card" style:--curve={color} {@attach revealAs('curve', item.name)}>
  <button
    class="grip"
    aria-label="Move {item.name}"
    title="Drag to reorder"
    onpointerdown={(e) => mover.start(e)}
    onpointermove={(e) => mover.follow(e)}
    onpointerup={() => mover.end()}
    onpointercancel={() => mover.end()}
    onkeydown={(e) => {
      if (!(e.key in STEPS)) return
      e.preventDefault()
      mover.step(STEPS[e.key])
    }}
  >
    <svg width={GRIP_COLUMNS * 5} height="8" viewBox="0 0 {GRIP_COLUMNS * 5} 8" fill="currentColor" aria-hidden="true">
      {#each { length: GRIP_COLUMNS } as _, column (column)}
        <circle cx={column * 5 + 2.5} cy="1.5" r="1.3" />
        <circle cx={column * 5 + 2.5} cy="6.5" r="1.3" />
      {/each}
    </svg>
  </button>
  <header>
    <ColorDot curve={item.name} {color} />
    <NameField value={item.name} {nodeRef} label="Curve name" strong />
    <span class="chip kind">{BEHAVIOR_LABELS[kind]}</span>
    <Menu items={menu} label="Curve actions" small />
  </header>

  <CurveChart
    {kind}
    {item}
    {color}
    bind:selected
    caption={target ? describeTarget(target) : flat ? `Always ${Math.min(flat.value, 100)}%, whatever the temperature` : undefined}
  />

  <div class="rows">
    {#if kind !== 'Flat'}
      <div class="row">
        <span class="label">Temperature</span>
        <div class="content">
          <TemperaturePicker
            value={(item as Graph).input}
            label="Temperature this curve follows"
            assign={(c, name) => {
              // Through the edited config, so the change is part of the same
              // step of history as anything the picker adds on the way.
              const own = c[nodeRef.kind as 'Graph'][nodeRef.index]
              if (name === undefined) delete own.input
              else own.input = name
            }}
          />
        </div>
      </div>
    {/if}

    {#if graph}
      <!-- The hint gives way first, then the button's word; the button
           itself stays on this line. -->
      <div class="row points" class:editing={point}>
        <span class="label">Point</span>
        <div class="content">
          {#if point}
            <span class="keep">
              <NumberField value={point.temp} min={0} max={255} unit="°C" label="Point temperature" onchange={(v) => setPoint('temp', v)} />
              <NumberField value={point.percent} min={0} max={100} unit="%" label="Point speed" onchange={(v) => setPoint('percent', v)} />
            </span>
            <button
              class="btn icon small ghost"
              title="Remove this point"
              aria-label="Remove this point"
              onclick={removePoint}
              disabled={graph.coord.length <= 1}
            >
              <Icon name="trash" size={14} />
            </button>
            <span class="grow"></span>
          {:else}
            <span class="muted hint">{graph.coord.length} {graph.coord.length === 1 ? 'point' : 'points'} · select one to edit it</span>
          {/if}
          <button class="btn small add" title="Add a point" onclick={addPoint}><Icon name="plus" size={14} /><span class="word">Point</span></button>
        </div>
      </div>
    {:else if linear}
      <div class="row">
        <span class="label">Start</span>
        <div class="content">
          <NumberField value={linear.minSpeed} min={0} max={linear.maxSpeed} unit="%" label="Start speed" onchange={(v) => studio.edit(() => (linear.minSpeed = v))} />
          <span class="keep">
            <span class="label to">up to</span>
            <NumberField value={linear.minTemp} min={0} max={linear.maxTemp - 1} unit="°C" label="Start temperature" onchange={(v) => studio.edit(() => (linear.minTemp = v))} />
          </span>
        </div>
      </div>
      <div class="row">
        <span class="label">End</span>
        <div class="content">
          <NumberField value={linear.maxSpeed} min={linear.minSpeed} max={100} unit="%" label="End speed" onchange={(v) => studio.edit(() => (linear.maxSpeed = v))} />
          <span class="keep">
            <span class="label to">from</span>
            <NumberField value={linear.maxTemp} min={linear.minTemp + 1} max={255} unit="°C" label="End temperature" onchange={(v) => studio.edit(() => (linear.maxTemp = v))} />
          </span>
        </div>
      </div>
    {:else if target}
      <div class="row">
        <span class="label">Idle</span>
        <div class="content">
          <NumberField value={target.idleSpeed} min={0} max={100} unit="%" label="Idle speed" onchange={(v) => studio.edit(() => (target.idleSpeed = v))} />
          <span class="keep">
            <span class="label to">back at</span>
            <NumberField value={target.idleTemp} min={0} max={target.loadTemp - 1} unit="°C" label="Idle temperature" onchange={(v) => studio.edit(() => (target.idleTemp = v))} />
          </span>
        </div>
      </div>
      <div class="row">
        <span class="label">Load</span>
        <div class="content">
          <NumberField value={target.loadSpeed} min={0} max={100} unit="%" label="Load speed" onchange={(v) => studio.edit(() => (target.loadSpeed = v))} />
          <span class="keep">
            <span class="label to">from</span>
            <NumberField value={target.loadTemp} min={target.idleTemp + 1} max={255} unit="°C" label="Load temperature" onchange={(v) => studio.edit(() => (target.loadTemp = v))} />
          </span>
        </div>
      </div>
    {:else if flat}
      <div class="row">
        <span class="label">Speed</span>
        <div class="content">
          <input
            class="slider"
            type="range"
            min="0"
            max="100"
            value={Math.min(flat.value, 100)}
            aria-label="Fixed speed"
            onpointerdown={() => studio.beginGesture()}
            oninput={(e) => (flat.value = Number(e.currentTarget.value))}
            onchange={() => studio.endGesture()}
          />
          <NumberField value={flat.value} min={0} max={100} unit="%" label="Fixed speed" onchange={(v) => studio.edit(() => (flat.value = v))} />
        </div>
      </div>
    {/if}

    {#each issues as issue, i (i)}
      <div class="issue {issue.severity}">
        <Icon name={issue.severity === 'error' ? 'error' : 'warning'} size={14} />
        <span>{issue.message}</span>
      </div>
    {/each}

    <div class="foot">
      {#if users.length}
        <button bind:this={usersAnchor} class="users" aria-haspopup="dialog" aria-expanded={usersOpen} onclick={() => (usersOpen = !usersOpen)}>
          <Icon name="fan" size={13} />
          <span>{usedBy}</span>
        </button>
      {:else}
        <span class="users none" title="Choose this curve for a fan in the fan list">
          <Icon name="fan" size={13} />
          <span>{usedBy}</span>
        </span>
      {/if}
    </div>
  </div>
</article>

<Popover anchor={usersAnchor} bind:open={usersOpen} width={260} align="end" label="Fans using {item.name}">
  <div class="fans">
    <div class="fans-head">Fans using this curve</div>
    {#each users as fan (fan.name)}
      <button class="fan" onclick={() => showFan(fan.name)}>
        <Icon name="fan" size={14} />
        <span class="fan-name">{fan.name}</span>
        {#if !fan.active}<span class="off">off</span>{/if}
        <span class="go">Show</span>
      </button>
    {/each}
    <p class="fans-note">Change which curve a fan uses in the fan list.</p>
  </div>
</Popover>

<style>
  .card {
    position: relative;
    container: card / inline-size;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 12px 14px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    min-width: 0;
  }
  /* The drag handle fills the card's top padding, edge to edge. */
  .grip {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 12px;
    padding: 0;
    border: none;
    border-radius: calc(var(--radius) - 1px) calc(var(--radius) - 1px) 0 0;
    background: transparent;
    color: var(--muted);
    cursor: grab;
    opacity: 0.5;
    touch-action: none;
  }
  .card:hover .grip,
  .grip:focus-visible {
    opacity: 1;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: 2px;
  }
  .kind {
    background: color-mix(in srgb, var(--curve) 16%, transparent);
    color: var(--text-2);
  }
  .rows {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  /* A label column, and the row's content, which wraps within its own
     column. */
  .row {
    display: grid;
    grid-template-columns: var(--label-width) minmax(0, 1fr);
    column-gap: 8px;
    align-items: center;
    min-height: 30px;
  }
  .content {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 8px;
    min-width: 0;
  }
  .rows {
    --label-width: 84px;
  }
  .points .content {
    flex-wrap: nowrap;
  }
  /* The words before the second value of a row ("back at", "from") take
     the same width, right against their value, so the values line up from
     row to row. */
  .to {
    min-width: 3.3em;
    text-align: right;
  }
  .points .hint {
    flex: 1 1 0;
    min-width: 0;
  }
  .add {
    flex: none;
  }
  /* A narrow card: a narrower label column, and the add button keeps only
     its + while a point's values are showing. */
  @container card (max-width: 420px) {
    .rows {
      --label-width: 74px;
    }
    .points.editing .add {
      width: 26px;
      padding: 0;
    }
    .points.editing .add .word {
      display: none;
    }
  }
  .grow {
    flex: 1;
  }
  .hint {
    font-size: 12.5px;
  }
  .slider {
    flex: 1;
    min-width: 120px;
    accent-color: var(--curve);
  }

  /* At the bottom of the card, which may be taller than its content when
     a card beside it needs more room. */
  .foot {
    display: flex;
    justify-content: flex-end;
    margin-top: auto;
  }
  .users {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 100%;
    padding: 2px 6px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--muted);
    font-size: 12px;
  }
  .users span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  button.users {
    cursor: pointer;
  }
  button.users:hover,
  button.users[aria-expanded='true'] {
    color: var(--text-2);
    background: var(--surface-2);
  }
  .users.none {
    opacity: 0.8;
  }

  .fans {
    display: flex;
    flex-direction: column;
    padding: 6px;
    overflow-y: auto;
  }
  .fans-head {
    padding: 4px 8px 6px;
    font-size: 11px;
    font-weight: 650;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .fan {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border: 0;
    border-radius: 7px;
    background: none;
    color: var(--text-2);
    text-align: left;
    cursor: pointer;
  }
  .fan:hover {
    background: var(--surface-3);
  }
  .fan-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text);
  }
  .off {
    font-size: 11.5px;
    color: var(--muted);
  }
  .go {
    font-size: 12px;
    color: var(--accent-strong);
    opacity: 0;
  }
  .fan:hover .go,
  .fan:focus-visible .go {
    opacity: 1;
  }
  .fans-note {
    margin: 6px 8px 2px;
    font-size: 12px;
    color: var(--muted);
  }
</style>
