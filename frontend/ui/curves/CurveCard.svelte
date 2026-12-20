<script lang="ts" module>
  /** What the card's drag handle reports to the grid that moves it. */
  export interface CardMover {
    start(e: PointerEvent): void
    follow(e: PointerEvent): void
    end(): void
    /** Moves the card by one place, for the arrow keys. */
    step(by: -1 | 1): void
  }
</script>

<script lang="ts">
  // One curve: its chart, the temperature it follows, and in small print the
  // fans that use it. Fans are linked to curves in the fan list.

  import { issuesFor } from '../../fan-control/issues'
  import { fixedSpeed } from '../../fan-control/speeds'
  import type { Curve, TwoSpeedCurve } from '../../studio/config'
  import { addPointInWidestGap, convertToPoints, duplicateCurve } from '../../studio/curves'
  import { CURVE_SHAPES } from '../../studio/labels'
  import { remove as removeItem } from '../../studio/names'
  import { studio } from '../../studio/studio.svelte'
  import { toasts } from '../../studio/toasts.svelte'
  import ColorDot from '../controls/ColorDot.svelte'
  import Icon from '../controls/Icon.svelte'
  import Menu, { type MenuEntry } from '../controls/Menu.svelte'
  import NameField from '../controls/NameField.svelte'
  import NumberField from '../controls/NumberField.svelte'
  import Popover from '../controls/Popover.svelte'
  import { navigation, revealAs } from '../navigation.svelte'
  import TemperaturePicker from '../temperatures/TemperaturePicker.svelte'
  import CurveChart from './CurveChart.svelte'

  let { curve, index, color, mover }: { curve: Curve; index: number; color: string; mover: CardMover } = $props()

  /** How many columns of dots the drag handle shows: the fan cards' handle, lying down. */
  const GRIP_COLUMNS = 6

  const STEPS: Record<string, -1 | 1> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }

  let selected = $state<number | null>(null)

  const point = $derived(curve.shape === 'points' && selected !== null ? curve.points[selected] : null)
  const ref = $derived({ list: 'curves' as const, index })
  const users = $derived(studio.config?.fans.filter((fan) => fan.curve === curve.name) ?? [])
  const issues = $derived(issuesFor(studio.issues, ref))
  const caption = $derived.by(() => {
    if (curve.shape === 'twoSpeed') return describeTwoSpeed(curve)
    if (curve.shape === 'fixed') return `Always ${fixedSpeed(curve)}%, whatever the temperature`
    return undefined
  })

  let usersAnchor = $state<HTMLButtonElement>()
  let usersOpen = $state(false)

  /** "Used by CPU fan, Rear fan and 2 more". */
  const usedBy = $derived.by(() => {
    if (users.length === 0) return 'Not used by any fan'
    const names = users.map((fan) => fan.name)
    if (names.length <= 2) return `Used by ${names.join(' and ')}`
    return `Used by ${names[0]}, ${names[1]} and ${names.length - 2} more`
  })

  const menu: MenuEntry[] = $derived([
    { label: 'Duplicate', icon: 'copy', onclick: () => studio.edit((config) => duplicateCurve(config, index)) },
    ...(curve.shape === 'line'
      ? [
          {
            label: 'Turn into a curve with points',
            icon: 'curve' as const,
            hint: 'same shape',
            onclick: () => studio.edit((config) => convertToPoints(config, index)),
          },
        ]
      : []),
    'separator',
    { label: 'Delete', icon: 'trash', danger: true, onclick: remove },
  ])

  /** A two-speed curve in words, which a single line cannot draw. */
  function describeTwoSpeed({ idle, load }: TwoSpeedCurve): string {
    return `${idle.speed}% until ${load.temp} °C, then ${load.speed}% until it falls to ${idle.temp} °C`
  }

  function remove() {
    const name = curve.name
    studio.edit((config) => removeItem(config, ref))
    toasts.show('info', `Deleted "${name}".`, { label: 'Undo', run: () => studio.undo() })
  }

  function showFan(name: string) {
    usersOpen = false
    navigation.reveal('fan', name)
  }

  /** Edits the curve as one step of history. */
  function change(edit: () => void) {
    studio.edit(edit)
  }

  function addPoint() {
    if (curve.shape !== 'points') return
    const pointsCurve = curve
    let added: number | null = null
    studio.edit(() => (added = addPointInWidestGap(pointsCurve)))
    if (added === null) toasts.show('info', 'There is no room for another point; drag the points apart first.')
    else selected = added
  }

  function removePoint() {
    if (curve.shape !== 'points' || selected === null || curve.points.length <= 1) return
    const { points } = curve
    const removed = selected
    studio.edit(() => points.splice(removed, 1))
    selected = null
  }

  function setPoint(field: 'temp' | 'speed', value: number) {
    if (curve.shape !== 'points' || selected === null) return
    const { points } = curve
    const edited = points[selected]
    if (field === 'temp' && points.some((other) => other !== edited && other.temp === value)) {
      toasts.show('error', `There is already a point at ${value} °C.`)
      return
    }
    studio.edit(() => {
      edited[field] = value
      points.sort((a, b) => a.temp - b.temp)
    })
    selected = points.indexOf(edited)
  }
</script>

<article class="card" style:--curve={color} {@attach revealAs('curve', curve.name)}>
  <button
    class="grip"
    aria-label="Move {curve.name}"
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
    <ColorDot curve={curve.name} {color} />
    <NameField value={curve.name} item={ref} label="Curve name" strong />
    <span class="chip kind">{CURVE_SHAPES[curve.shape].label}</span>
    <Menu items={menu} label="Curve actions" small />
  </header>

  <CurveChart {curve} {color} bind:selected {caption} />

  <div class="rows">
    {#if curve.shape !== 'fixed'}
      {@const following = curve}
      <div class="row">
        <span class="label">Temperature</span>
        <div class="content">
          <TemperaturePicker
            value={following.temperature}
            label="Temperature this curve follows"
            assign={(config, name) => {
              // Through the edited configuration, so the change is part of
              // the same step of history as anything the picker adds on the way.
              const edited = config.curves[index]
              if (edited.shape === 'fixed') return
              if (name === undefined) delete edited.temperature
              else edited.temperature = name
            }}
          />
        </div>
      </div>
    {/if}

    {#if curve.shape === 'points'}
      {@const { points } = curve}
      <!-- The hint gives way first, then the button's word; the button itself stays on this line. -->
      <div class="row points" class:editing={point}>
        <span class="label">Point</span>
        <div class="content">
          {#if point}
            <span class="keep">
              <NumberField value={point.temp} min={0} max={255} unit="°C" label="Point temperature" onchange={(v) => setPoint('temp', v)} />
              <NumberField value={point.speed} min={0} max={100} unit="%" label="Point speed" onchange={(v) => setPoint('speed', v)} />
            </span>
            <button
              class="btn icon small ghost"
              title="Remove this point"
              aria-label="Remove this point"
              onclick={removePoint}
              disabled={points.length <= 1}
            >
              <Icon name="trash" size={14} />
            </button>
            <span class="grow"></span>
          {:else}
            <span class="muted hint">{points.length} {points.length === 1 ? 'point' : 'points'} · select one to edit it</span>
          {/if}
          <button class="btn small add" title="Add a point" onclick={addPoint}><Icon name="plus" size={14} /><span class="word">Point</span></button>
        </div>
      </div>
    {:else if curve.shape === 'line'}
      {@const { start, end } = curve}
      <div class="row">
        <span class="label">Start</span>
        <div class="content">
          <NumberField value={start.speed} min={0} max={end.speed} unit="%" label="Start speed" onchange={(v) => change(() => (start.speed = v))} />
          <span class="keep">
            <span class="label to">up to</span>
            <NumberField value={start.temp} min={0} max={end.temp - 1} unit="°C" label="Start temperature" onchange={(v) => change(() => (start.temp = v))} />
          </span>
        </div>
      </div>
      <div class="row">
        <span class="label">End</span>
        <div class="content">
          <NumberField value={end.speed} min={start.speed} max={100} unit="%" label="End speed" onchange={(v) => change(() => (end.speed = v))} />
          <span class="keep">
            <span class="label to">from</span>
            <NumberField value={end.temp} min={start.temp + 1} max={255} unit="°C" label="End temperature" onchange={(v) => change(() => (end.temp = v))} />
          </span>
        </div>
      </div>
    {:else if curve.shape === 'twoSpeed'}
      {@const { idle, load } = curve}
      <div class="row">
        <span class="label">Idle</span>
        <div class="content">
          <NumberField value={idle.speed} min={0} max={100} unit="%" label="Idle speed" onchange={(v) => change(() => (idle.speed = v))} />
          <span class="keep">
            <span class="label to">back at</span>
            <NumberField value={idle.temp} min={0} max={load.temp - 1} unit="°C" label="Idle temperature" onchange={(v) => change(() => (idle.temp = v))} />
          </span>
        </div>
      </div>
      <div class="row">
        <span class="label">Load</span>
        <div class="content">
          <NumberField value={load.speed} min={0} max={100} unit="%" label="Load speed" onchange={(v) => change(() => (load.speed = v))} />
          <span class="keep">
            <span class="label to">from</span>
            <NumberField value={load.temp} min={idle.temp + 1} max={255} unit="°C" label="Load temperature" onchange={(v) => change(() => (load.temp = v))} />
          </span>
        </div>
      </div>
    {:else}
      {@const fixed = curve}
      <div class="row">
        <span class="label">Speed</span>
        <div class="content">
          <input
            class="slider"
            type="range"
            min="0"
            max="100"
            value={Math.min(fixed.speed, 100)}
            aria-label="Fixed speed"
            onpointerdown={() => studio.beginGesture()}
            oninput={(e) => (fixed.speed = Number(e.currentTarget.value))}
            onchange={() => studio.endGesture()}
          />
          <NumberField value={fixed.speed} min={0} max={100} unit="%" label="Fixed speed" onchange={(v) => change(() => (fixed.speed = v))} />
        </div>
      </div>
    {/if}

    {#each issues as issue, place (place)}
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

<Popover anchor={usersAnchor} bind:open={usersOpen} width={260} align="end" label="Fans using {curve.name}">
  <div class="fans">
    <div class="fans-head">Fans using this curve</div>
    {#each users as fan (fan.name)}
      <button class="fan" onclick={() => showFan(fan.name)}>
        <Icon name="fan" size={14} />
        <span class="fan-name">{fan.name}</span>
        {#if !fan.driven}<span class="off">off</span>{/if}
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
