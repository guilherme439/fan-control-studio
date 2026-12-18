<script lang="ts">
  // One behavior: its chart, the temperature it follows, the fans that
  // follow it.

  import { describeTarget } from '../lib/evaluate'
  import { BEHAVIOR_LABELS, convertLinearToGraph, duplicateBehavior, emptyConfig, removeNode, type NodeRef } from '../lib/model'
  import { studio } from '../lib/studio.svelte'
  import type { Behavior, BehaviorKind, Flat, Graph, Linear, Target } from '../lib/types'
  import { issuesFor } from '../lib/validate'
  import CurveChart from './CurveChart.svelte'
  import Icon from './Icon.svelte'
  import Menu, { type MenuEntry } from './Menu.svelte'
  import NameField from './NameField.svelte'
  import NumberField from './NumberField.svelte'
  import SourcePicker from './SourcePicker.svelte'

  let { nodeRef, item, color }: { nodeRef: NodeRef; item: Behavior; color: string } = $props()

  const kind = $derived(nodeRef.kind as BehaviorKind)
  let selected = $state<number | null>(null)

  const config = $derived(studio.config ?? emptyConfig())
  const followers = $derived(config.Control.map((c, index) => ({ c, index })).filter(({ c }) => c.input === item.name))
  const others = $derived(config.Control.map((c, index) => ({ c, index })).filter(({ c }) => c.input !== item.name))
  const issues = $derived(issuesFor(studio.issues, nodeRef.kind, nodeRef.index))

  const graph = $derived(kind === 'Graph' ? (item as Graph) : null)
  const linear = $derived(kind === 'Linear' ? (item as Linear) : null)
  const target = $derived(kind === 'Target' ? (item as Target) : null)
  const flat = $derived(kind === 'Flat' ? (item as Flat) : null)
  const point = $derived(graph && selected !== null ? graph.coord[selected] : null)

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

  function follow(index: number) {
    studio.edit((c) => {
      c.Control[index].input = item.name
      c.Control[index].active = true
    })
  }

  function unfollow(index: number) {
    studio.edit((c) => {
      delete c.Control[index].input
    })
  }
</script>

<article class="card" style:--curve={color}>
  <header>
    <span class="dot" style:background={color}></span>
    <NameField value={item.name} {nodeRef} label="Curve name" strong />
    <span class="chip kind">{BEHAVIOR_LABELS[kind]}</span>
    <Menu items={menu} label="Curve actions" small />
  </header>

  <CurveChart {kind} {item} {color} bind:selected />

  <div class="rows">
    {#if kind !== 'Flat'}
      <div class="row">
        <span class="label"><Icon name="thermometer" size={14} /> Follows</span>
        <SourcePicker
          value={(item as Graph).input}
          label="Temperature this curve follows"
          assign={(_, name) => {
            if (name === undefined) delete (item as Graph).input
            else (item as Graph).input = name
          }}
        />
      </div>
    {/if}

    {#if graph}
      <div class="row">
        <span class="label">Point</span>
        {#if point}
          <NumberField value={point.temp} min={0} max={255} unit="°C" label="Point temperature" onchange={(v) => setPoint('temp', v)} />
          <NumberField value={point.percent} min={0} max={100} unit="%" label="Point speed" onchange={(v) => setPoint('percent', v)} />
          <button class="btn small ghost" onclick={removePoint} disabled={graph.coord.length <= 1}>
            <Icon name="trash" size={14} /> Remove
          </button>
        {:else}
          <span class="muted hint">{graph.coord.length} {graph.coord.length === 1 ? 'point' : 'points'} · select one to type exact values</span>
        {/if}
        <span class="grow"></span>
        <button class="btn small" onclick={addPoint}><Icon name="plus" size={14} /> Point</button>
      </div>
    {:else if linear}
      <div class="row">
        <span class="label">Start</span>
        <NumberField value={linear.minSpeed} min={0} max={linear.maxSpeed} unit="%" label="Start speed" onchange={(v) => studio.edit(() => (linear.minSpeed = v))} />
        <span class="label to">up to</span>
        <NumberField value={linear.minTemp} min={0} max={linear.maxTemp - 1} unit="°C" label="Start temperature" onchange={(v) => studio.edit(() => (linear.minTemp = v))} />
      </div>
      <div class="row">
        <span class="label">End</span>
        <NumberField value={linear.maxSpeed} min={linear.minSpeed} max={100} unit="%" label="End speed" onchange={(v) => studio.edit(() => (linear.maxSpeed = v))} />
        <span class="label to">from</span>
        <NumberField value={linear.maxTemp} min={linear.minTemp + 1} max={255} unit="°C" label="End temperature" onchange={(v) => studio.edit(() => (linear.maxTemp = v))} />
      </div>
    {:else if target}
      <div class="row">
        <span class="label">Idle</span>
        <NumberField value={target.idleSpeed} min={0} max={100} unit="%" label="Idle speed" onchange={(v) => studio.edit(() => (target.idleSpeed = v))} />
        <span class="label to">back at</span>
        <NumberField value={target.idleTemp} min={0} max={target.loadTemp - 1} unit="°C" label="Idle temperature" onchange={(v) => studio.edit(() => (target.idleTemp = v))} />
      </div>
      <div class="row">
        <span class="label">Load</span>
        <NumberField value={target.loadSpeed} min={0} max={100} unit="%" label="Load speed" onchange={(v) => studio.edit(() => (target.loadSpeed = v))} />
        <span class="label to">from</span>
        <NumberField value={target.loadTemp} min={target.idleTemp + 1} max={255} unit="°C" label="Load temperature" onchange={(v) => studio.edit(() => (target.loadTemp = v))} />
      </div>
      <p class="explain">{describeTarget(target)}</p>
    {:else if flat}
      <div class="row">
        <span class="label">Speed</span>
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
    {/if}

    <div class="row fans">
      <span class="label"><Icon name="fan" size={14} /> Fans</span>
      <div class="chips">
        {#each followers as { c, index } (index)}
          <span class="chip" class:off={!c.active} title={c.active ? c.name : `${c.name} is switched off`}>
            {c.name}
            <button class="unlink" aria-label="Stop {c.name} following this curve" onclick={() => unfollow(index)}>
              <Icon name="x" size={12} />
            </button>
          </span>
        {:else}
          <span class="muted hint">No fan follows this curve yet.</span>
        {/each}
        {#if others.length}
          <Menu
            label="Make a fan follow this curve"
            icon="plus"
            small
            align="left"
            items={others.map(({ c, index }) => ({
              label: c.name,
              hint: c.input ? `follows ${c.input}` : undefined,
              onclick: () => follow(index),
            }))}
          />
        {/if}
      </div>
    </div>

    {#each issues as issue, i (i)}
      <div class="issue {issue.severity}">
        <Icon name={issue.severity === 'error' ? 'error' : 'warning'} size={14} />
        <span>{issue.message}</span>
      </div>
    {/each}
  </div>
</article>

<style>
  .card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 12px 14px 14px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    min-width: 0;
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
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 30px;
    flex-wrap: wrap;
  }
  .row > .label:first-child {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    width: 76px;
    flex: none;
  }
  .to {
    margin: 0 2px;
  }
  .grow {
    flex: 1;
  }
  .hint {
    font-size: 12.5px;
  }
  .explain {
    margin: 0 0 0 84px;
    font-size: 12.5px;
    color: var(--text-2);
  }
  .slider {
    flex: 1;
    min-width: 120px;
    accent-color: var(--curve);
  }
  .fans {
    align-items: flex-start;
  }
  .fans > .label {
    margin-top: 5px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
    min-height: 28px;
  }
  .chips .chip {
    height: 26px;
    padding-right: 4px;
    background: color-mix(in srgb, var(--curve) 18%, var(--surface-2));
    color: var(--text);
  }
  .chip.off {
    opacity: 0.55;
    text-decoration: line-through;
  }
  .unlink {
    display: inline-flex;
    padding: 2px;
    border: 0;
    border-radius: 50%;
    background: none;
    color: var(--muted);
    cursor: pointer;
  }
  .unlink:hover {
    color: var(--text);
    background: var(--surface-3);
  }
</style>
