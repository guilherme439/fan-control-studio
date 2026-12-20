<script lang="ts">
  // One fan: its name, whether fan-control drives it, the curve that sets its
  // speed and the fan output it drives.

  import { issuesFor } from '../../fan-control/issues'
  import { curveColors } from '../../preferences/curveColors.svelte'
  import type { Fan } from '../../studio/config'
  import { newCurve } from '../../studio/curves'
  import { groupByDevice } from '../../studio/hardware'
  import { CURVE_SHAPES } from '../../studio/labels'
  import { remove as removeItem, uniqueName } from '../../studio/names'
  import { studio } from '../../studio/studio.svelte'
  import { toasts } from '../../studio/toasts.svelte'
  import ColorDot from '../controls/ColorDot.svelte'
  import Icon from '../controls/Icon.svelte'
  import Menu from '../controls/Menu.svelte'
  import NameField from '../controls/NameField.svelte'
  import Switch from '../controls/Switch.svelte'
  import { navigation, revealAs } from '../navigation.svelte'
  import type { ListDrag } from './listDrag.svelte'

  let {
    fan,
    index,
    drag,
    onstart,
    onstep,
  }: {
    fan: Fan
    index: number
    drag: ListDrag
    /** The pointer went down on a drag handle. */
    onstart: (e: PointerEvent) => void
    /** An arrow key asks to move the fan one place up or down. */
    onstep: (by: -1 | 1) => void
  } = $props()

  /** How many rows of dots each drag handle shows. */
  const GRIP_ROWS = 6

  /** The curve list's entry for making a new curve, rather than picking one. */
  const NEW_CURVE = '\u0000new-curve'

  const STEPS: Record<string, -1 | 1> = { ArrowUp: -1, ArrowDown: 1 }

  const ref = $derived({ list: 'fans' as const, index })
  const curves = $derived(studio.config?.curves ?? [])
  const fans = $derived(studio.config?.fans ?? [])
  const outputs = $derived(studio.hardware?.outputs ?? [])
  const color = $derived(fan.curve ? curveColors.colorOf(fan.curve) : undefined)
  const issues = $derived(issuesFor(studio.issues, ref))
  const lifted = $derived(drag.current?.from === index)
  const outputLabel = $derived.by(() => {
    const output = outputs.find((part) => part.id === fan.output)
    if (output) return `${output.shortName} · ${output.device}`
    if (!fan.output) return 'No output'
    return studio.hardware ? 'Not on this computer' : fan.output
  })

  function setCurve(value: string) {
    if (value === NEW_CURVE) return newCurveForFan()
    studio.edit((config) => {
      const edited = config.fans[index]
      if (!value) {
        delete edited.curve
        return
      }
      // Picking a curve for a fan that was left alone means wanting it driven.
      if (!edited.curve) edited.driven = true
      edited.curve = value
    })
  }

  /** A new curve, named after the fan, which the fan then uses. */
  function newCurveForFan() {
    let name = ''
    studio.edit((config) => {
      const edited = config.fans[index]
      name = uniqueName(config, `${edited.name} curve`)
      config.curves.push(newCurve('points', name))
      edited.curve = name
      edited.driven = true
    })
    navigation.reveal('curve', name)
  }

  function setOutput(id: string) {
    studio.edit((config) => {
      if (id) config.fans[index].output = id
      else delete config.fans[index].output
    })
  }

  function remove() {
    const name = fan.name
    studio.edit((config) => removeItem(config, ref))
    toasts.show('info', `Removed "${name}". fan-control will leave that fan alone.`, { label: 'Undo', run: () => studio.undo() })
  }
</script>

{#snippet handle(first: boolean)}
  <!-- Two per card, one in each side margin. Only the first shows its dots and takes the keyboard. -->
  <button
    class="grip"
    aria-label="Move {fan.name}"
    aria-hidden={first ? undefined : 'true'}
    tabindex={first ? undefined : -1}
    title="Drag to reorder"
    onpointerdown={onstart}
    onpointermove={(e) => drag.follow(e)}
    onpointerup={() => drag.end()}
    onpointercancel={() => drag.end()}
    onkeydown={(e) => {
      if (!(e.key in STEPS)) return
      e.preventDefault()
      onstep(STEPS[e.key])
    }}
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

<li
  class="fan"
  class:off={!fan.driven}
  class:lifted
  class:sliding={drag.current !== null && !lifted}
  style:transform={drag.current ? `translateY(${drag.offsetOf(index)}px)` : undefined}
  {@attach revealAs('fan', fan.name)}
>
  {@render handle(true)}
  <div class="body">
    <div class="top">
      {#if color && fan.curve}
        <ColorDot curve={fan.curve} {color} />
      {:else}
        <span class="dot" style:border="1.5px solid var(--border-strong)" title="No curve: fan-control leaves this fan alone"></span>
      {/if}
      <NameField value={fan.name} item={ref} label="Fan name" />
      <Switch
        checked={fan.driven}
        label={fan.driven ? 'fan-control drives this fan' : 'fan-control leaves this fan alone'}
        onchange={(driven) => studio.edit((config) => (config.fans[index].driven = driven))}
      />
      <Menu label="Fan actions" small items={[{ label: 'Remove', icon: 'trash', danger: true, onclick: remove }]} />
    </div>
    <label class="line">
      <span class="label">Curve</span>
      <select class="field" value={fan.curve ?? ''} onchange={(e) => setCurve(e.currentTarget.value)}>
        <option value="">None (left alone)</option>
        {#if fan.curve && !curves.some((curve) => curve.name === fan.curve)}
          <option value={fan.curve}>{fan.curve} (missing)</option>
        {/if}
        {#each curves as curve (curve.name)}
          <option value={curve.name}>{curve.name} · {CURVE_SHAPES[curve.shape].label}</option>
        {/each}
        <option value={NEW_CURVE}>{curves.length ? '+ New curve…' : '+ New curve for this fan'}</option>
      </select>
    </label>
    <label class="line">
      <span class="label">Output</span>
      <select class="field output" value={fan.output ?? ''} title={outputLabel} onchange={(e) => setOutput(e.currentTarget.value)}>
        {#if !fan.output}<option value="">None</option>{/if}
        {#if fan.output && !outputs.some((part) => part.id === fan.output)}
          <option value={fan.output}>{studio.hardware ? `Not on this computer (${fan.output})` : fan.output}</option>
        {/if}
        {#each groupByDevice(outputs) as group (group.label)}
          <optgroup label={group.label}>
            {#each group.parts as output (output.id)}
              {@const other = fans.find((candidate, place) => place !== index && candidate.output === output.id)}
              <option value={output.id}>{output.shortName}{other ? `  (also ${other.name})` : ''}</option>
            {/each}
          </optgroup>
        {/each}
      </select>
    </label>
    {#each issues as issue, place (place)}
      <div class="issue {issue.severity}"><Icon name={issue.severity === 'error' ? 'error' : 'warning'} size={14} /><span>{issue.message}</span></div>
    {/each}
  </div>
  {@render handle(false)}
</li>

<style>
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
  /* While a card is dragged, the others slide aside to open its landing place. */
  .fan.sliding {
    transition: transform 150ms ease-out;
  }
  .fan.lifted {
    z-index: 2;
    border-color: var(--accent);
    box-shadow: var(--shadow);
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
  /* A narrow ⋮ button, so the row ends close to its dots, where the lists end too. */
  .top :global(.menu > .btn.icon) {
    width: 12px;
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
</style>
