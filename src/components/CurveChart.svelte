<script lang="ts" module>
  let nextId = 0
</script>

<script lang="ts">
  // A behavior drawn as fan-control runs it, edited by dragging.
  //
  // Graph: any number of points; double-click to add one, right-click (or
  // Delete) to remove one. Linear: its two ends. Target: its idle and load
  // points. Flat: one level. Arrow keys move the selected handle, Shift for
  // steps of 5.

  import { flatSpeed, graphSpeed, linearSpeed, normalizedPoints } from '../lib/evaluate'
  import { studio } from '../lib/studio.svelte'
  import type { Behavior, BehaviorKind, Coord, Flat, Graph, Linear, Target } from '../lib/types'

  let {
    kind,
    item,
    color,
    selected = $bindable(null),
    caption,
  }: {
    kind: BehaviorKind
    item: Behavior
    color: string
    selected?: number | null
    /** The line under the chart when the pointer is not on it; by default,
     * how to edit it. */
    caption?: string
  } = $props()

  const uid = `chart-${++nextId}`
  const M = { l: 40, r: 16, t: 14, b: 28 }

  let width = $state(560)
  const W = $derived(Math.max(300, width))
  /** Taller on a bigger card, within limits, so the chart keeps a pleasant
   * shape at every card size. */
  const H = $derived(Math.round(Math.min(320, Math.max(180, W * 0.58))))
  const plotW = $derived(W - M.l - M.r)
  const plotH = $derived(H - M.t - M.b)

  /** The widest temperature the chart shows: 100 °C, unless the curve
   * already goes past it. */
  const xMax = $derived.by(() => {
    const temps =
      kind === 'Graph'
        ? (item as Graph).coord.map((c) => c.temp)
        : kind === 'Linear'
          ? [(item as Linear).maxTemp]
          : kind === 'Target'
            ? [(item as Target).loadTemp]
            : [0]
    const max = Math.max(0, ...temps)
    return max <= 100 ? 100 : Math.min(255, Math.ceil((max + 5) / 10) * 10)
  })

  const x = (t: number) => M.l + (Math.min(Math.max(t, 0), xMax) / xMax) * plotW
  const y = (p: number) => M.t + (1 - Math.min(Math.max(p, 0), 100) / 100) * plotH
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

  interface Handle {
    key: number
    temp: number
    percent: number
    label?: string
  }

  const handles = $derived.by((): Handle[] => {
    switch (kind) {
      case 'Graph':
        return (item as Graph).coord.map((c, i) => ({ key: i, temp: c.temp, percent: c.percent }))
      case 'Linear': {
        const l = item as Linear
        return [
          { key: 0, temp: l.minTemp, percent: l.minSpeed, label: 'Start' },
          { key: 1, temp: l.maxTemp, percent: l.maxSpeed, label: 'End' },
        ]
      }
      case 'Target': {
        const t = item as Target
        return [
          { key: 0, temp: t.idleTemp, percent: t.idleSpeed, label: 'Idle' },
          { key: 1, temp: t.loadTemp, percent: t.loadSpeed, label: 'Load' },
        ]
      }
      case 'Flat':
        return [{ key: 0, temp: xMax / 2, percent: flatSpeed(item as Flat) }]
    }
  })

  /** The line through the curve's points, before it goes flat at both ends. */
  const line = $derived.by((): Coord[] => {
    switch (kind) {
      case 'Graph':
        return normalizedPoints((item as Graph).coord)
      case 'Linear': {
        const l = item as Linear
        return [
          { temp: l.minTemp, percent: l.minSpeed },
          { temp: l.maxTemp, percent: l.maxSpeed },
        ]
      }
      case 'Flat':
        return [
          { temp: 0, percent: flatSpeed(item as Flat) },
          { temp: xMax, percent: flatSpeed(item as Flat) },
        ]
      default:
        return []
    }
  })

  const pathOf = (points: Coord[]) => points.map((p, i) => `${i ? 'L' : 'M'}${x(p.temp)},${y(p.percent)}`).join(' ')

  const area = $derived.by(() => {
    if (line.length === 0) return ''
    const first = line[0]
    const last = line[line.length - 1]
    const points = [{ temp: 0, percent: first.percent }, ...line, { temp: xMax, percent: last.percent }]
    return `${pathOf(points)} L${x(xMax)},${y(0)} L${x(0)},${y(0)} Z`
  })

  const tempTicks = $derived.by(() => {
    const step = plotW / (xMax / 10) >= 42 ? 10 : 20
    const ticks: number[] = []
    for (let t = 0; t <= xMax; t += 10) ticks.push(t)
    return ticks.map((t) => ({ t, labelled: t % step === 0 }))
  })
  const speedTicks = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]

  // Interaction

  let svg: SVGSVGElement
  let dragging = $state<number | null>(null)
  let hoverTemp = $state<number | null>(null)

  function fromPointer(e: PointerEvent | MouseEvent) {
    const rect = svg.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * W
    const py = ((e.clientY - rect.top) / rect.height) * H
    return {
      temp: Math.round(((px - M.l) / plotW) * xMax),
      percent: Math.round((1 - (py - M.t) / plotH) * 100),
      inside: px >= M.l - 4 && px <= W - M.r + 4 && py >= M.t - 4 && py <= H - M.b + 4,
    }
  }

  /** Graph point indexes in temperature order. */
  function graphOrder(coords: Coord[]): number[] {
    return coords.map((_, i) => i).sort((a, b) => coords[a].temp - coords[b].temp || a - b)
  }

  /** Moves a handle to where it may go: points keep their order, ends stay
   * apart, speeds stay within 0 to 100. */
  function move(key: number, temp: number, percent: number) {
    percent = clamp(percent, 0, 100)
    switch (kind) {
      case 'Graph': {
        const g = item as Graph
        const order = graphOrder(g.coord)
        const at = order.indexOf(key)
        const low = at > 0 ? g.coord[order[at - 1]].temp + 1 : 0
        const high = at < order.length - 1 ? g.coord[order[at + 1]].temp - 1 : xMax
        g.coord[key].temp = clamp(temp, low, Math.max(low, high))
        g.coord[key].percent = percent
        break
      }
      case 'Linear': {
        const l = item as Linear
        if (key === 0) {
          l.minTemp = clamp(temp, 0, l.maxTemp - 1)
          l.minSpeed = clamp(percent, 0, l.maxSpeed)
        } else {
          l.maxTemp = clamp(temp, l.minTemp + 1, xMax)
          l.maxSpeed = clamp(percent, l.minSpeed, 100)
        }
        break
      }
      case 'Target': {
        const t = item as Target
        if (key === 0) {
          t.idleTemp = clamp(temp, 0, t.loadTemp - 1)
          t.idleSpeed = percent
        } else {
          t.loadTemp = clamp(temp, t.idleTemp + 1, xMax)
          t.loadSpeed = percent
        }
        break
      }
      case 'Flat':
        ;(item as Flat).value = percent
        break
    }
  }

  function startDrag(e: PointerEvent, key: number) {
    if (e.button !== 0) return
    e.stopPropagation()
    svg.setPointerCapture(e.pointerId)
    svg.focus()
    selected = key
    dragging = key
    studio.beginGesture()
  }

  function onPointerMove(e: PointerEvent) {
    const p = fromPointer(e)
    if (dragging !== null) {
      move(dragging, p.temp, p.percent)
      return
    }
    hoverTemp = p.inside ? clamp(p.temp, 0, xMax) : null
  }

  function endDrag() {
    if (dragging === null) return
    dragging = null
    studio.endGesture()
  }

  function addPoint(e: MouseEvent) {
    if (kind !== 'Graph') return
    const p = fromPointer(e)
    if (!p.inside) return
    const g = item as Graph
    const temp = clamp(p.temp, 0, xMax)
    if (g.coord.some((c) => c.temp === temp)) return
    studio.edit(() => {
      g.coord.push({ temp, percent: clamp(p.percent, 0, 100) })
      g.coord.sort((a, b) => a.temp - b.temp)
    })
    selected = g.coord.findIndex((c) => c.temp === temp)
  }

  function removePoint(key: number) {
    if (kind !== 'Graph') return
    const g = item as Graph
    if (g.coord.length <= 1) return
    studio.edit(() => g.coord.splice(key, 1))
    selected = null
  }

  function onKeyDown(e: KeyboardEvent) {
    if (selected === null) return
    const h = handles.find((h) => h.key === selected)
    if (!h) return
    const step = e.shiftKey ? 5 : 1
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    }
    if (e.key in moves) {
      e.preventDefault()
      const [dt, dp] = moves[e.key]
      studio.edit(() => move(h.key, h.temp + dt, h.percent + dp))
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && kind === 'Graph') {
      e.preventDefault()
      removePoint(h.key)
    } else if (e.key === 'Escape') {
      selected = null
    }
  }

  /** What the curve does at the hovered temperature. */
  const readout = $derived.by(() => {
    if (hoverTemp === null || dragging !== null) return null
    const t = hoverTemp
    switch (kind) {
      case 'Graph': {
        const s = graphSpeed(item as Graph, t)
        return s === null ? null : { text: `${t} °C → ${s} %`, speed: s }
      }
      case 'Linear': {
        const s = linearSpeed(item as Linear, t)
        return { text: `${t} °C → ${s} %`, speed: s }
      }
      case 'Flat':
        return { text: `${t} °C → ${flatSpeed(item as Flat)} %`, speed: flatSpeed(item as Flat) }
      case 'Target': {
        const tg = item as Target
        if (t <= tg.idleTemp) return { text: `${t} °C → ${tg.idleSpeed} %`, speed: tg.idleSpeed }
        if (t >= tg.loadTemp) return { text: `${t} °C → ${tg.loadSpeed} %`, speed: tg.loadSpeed }
        return { text: `${t} °C → ${tg.idleSpeed} % or ${tg.loadSpeed} %, whichever it was at`, speed: null }
      }
    }
  })

  /** The handle being dragged, whose value floats beside it. */
  /** The end of an arrow from y1 to y2, stopped short of the handle there. */
  const short = (y1: number, y2: number) => (Math.abs(y2 - y1) < 20 ? y2 : y2 + Math.sign(y1 - y2) * 10)

  const active = $derived(dragging === null ? null : (handles.find((h) => h.key === dragging) ?? null))
  const target = $derived(kind === 'Target' ? (item as Target) : null)
</script>

<div class="chart" bind:clientWidth={width}>
  <!-- The chart is the control: it takes the pointer and the arrow keys itself. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <svg
    bind:this={svg}
    viewBox="0 0 {W} {H}"
    width={W}
    height={H}
    style:height="{H}px"
    role="application"
    aria-label="Fan speed by temperature. Drag the points to change it."
    tabindex="0"
    onpointermove={onPointerMove}
    onpointerup={endDrag}
    onpointercancel={endDrag}
    onpointerleave={() => (hoverTemp = null)}
    onpointerdown={(e) => {
      if (e.button === 0 && e.target === svg) selected = null
    }}
    ondblclick={addPoint}
    onkeydown={onKeyDown}
    class:dragging={dragging !== null}
  >
    <defs>
      <linearGradient id="{uid}-fill" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color={color} stop-opacity="0.28" />
        <stop offset="1" stop-color={color} stop-opacity="0.02" />
      </linearGradient>
      <marker id="{uid}-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0 0 10 5 0 10z" fill={color} />
      </marker>
    </defs>

    <!-- grid -->
    {#each speedTicks as p (p)}
      <line x1={M.l} x2={W - M.r} y1={y(p)} y2={y(p)} class:major={p % 50 === 0} class="grid" />
      {#if p % 20 === 0}
        <text x={M.l - 8} y={y(p) + 4} class="tick" text-anchor="end">{p}%</text>
      {/if}
    {/each}
    {#each tempTicks as tick (tick.t)}
      <line x1={x(tick.t)} x2={x(tick.t)} y1={M.t} y2={H - M.b} class="grid" />
      {#if tick.labelled}
        <text x={x(tick.t)} y={H - M.b + 18} class="tick" text-anchor="middle">{tick.t}°</text>
      {/if}
    {/each}

    {#if target}
      <!-- Target: two levels, and the band where it keeps whichever it had -->
      <rect
        x={x(target.idleTemp)}
        y={M.t}
        width={Math.max(0, x(target.loadTemp) - x(target.idleTemp))}
        height={plotH}
        fill={color}
        opacity="0.08"
      />
      <path d="M{x(0)},{y(target.idleSpeed)} L{x(target.loadTemp)},{y(target.idleSpeed)}" class="curve" stroke={color} />
      <path d="M{x(target.idleTemp)},{y(target.loadSpeed)} L{x(xMax)},{y(target.loadSpeed)}" class="curve" stroke={color} />
      <path
        d="M{x(target.loadTemp)},{y(target.idleSpeed)} L{x(target.loadTemp)},{short(y(target.idleSpeed), y(target.loadSpeed))}"
        class="jump"
        stroke={color}
        marker-end="url(#{uid}-arrow)"
      />
      <path
        d="M{x(target.idleTemp)},{y(target.loadSpeed)} L{x(target.idleTemp)},{short(y(target.loadSpeed), y(target.idleSpeed))}"
        class="jump"
        stroke={color}
        marker-end="url(#{uid}-arrow)"
      />
    {:else if line.length > 0}
      <path d={area} fill="url(#{uid}-fill)" />
      {#if line[0].temp > 0}
        <path d="M{x(0)},{y(line[0].percent)} L{x(line[0].temp)},{y(line[0].percent)}" class="flat-end" stroke={color} />
      {/if}
      {#if line[line.length - 1].temp < xMax}
        <path
          d="M{x(line[line.length - 1].temp)},{y(line[line.length - 1].percent)} L{x(xMax)},{y(line[line.length - 1].percent)}"
          class="flat-end"
          stroke={color}
        />
      {/if}
      <path d={pathOf(line)} class="curve" stroke={color} />
    {/if}

    <!-- what it does at the hovered temperature -->
    {#if readout}
      <line x1={x(hoverTemp!)} x2={x(hoverTemp!)} y1={M.t} y2={H - M.b} class="cursor" />
      {#if readout.speed !== null}
        <circle cx={x(hoverTemp!)} cy={y(readout.speed)} r="3.5" fill={color} />
      {/if}
    {/if}

    <!-- handles -->
    {#each handles as h (h.key)}
      <g
        class="handle"
        class:selected={selected === h.key}
        transform="translate({x(h.temp)},{y(h.percent)})"
        role="button"
        tabindex="-1"
        aria-label="{h.label ?? 'Point'} at {h.temp} °C, {h.percent} %"
        onpointerdown={(e) => startDrag(e, h.key)}
        oncontextmenu={(e) => {
          e.preventDefault()
          removePoint(h.key)
        }}
      >
        <circle r="14" class="hit" />
        <circle r={selected === h.key ? 7 : 5.5} fill={color} class="dot" />
      </g>
    {/each}

    {#if active}
      {@const ax = x(active.temp)}
      {@const ay = y(active.percent)}
      {@const label = kind === 'Flat' ? `${active.percent} %` : `${active.temp} °C · ${active.percent} %`}
      {@const w = label.length * 6.6 + 14}
      {@const lx = Math.min(Math.max(ax - w / 2, M.l), W - M.r - w)}
      {@const ly = ay - 34 < M.t - 6 ? ay + 14 : ay - 34}
      <g class="bubble" transform="translate({lx},{ly})">
        <rect width={w} height="22" rx="6" />
        <text x={w / 2} y="15" text-anchor="middle">{label}</text>
      </g>
    {/if}
  </svg>
  <div class="readout" aria-live="polite">
    {#if readout}{readout.text}{:else if caption}{caption}{:else if kind === 'Graph'}Drag points · double-click to add · right-click to remove{:else if kind === 'Flat'}Drag the line up or down{:else}Drag the points{/if}
  </div>
</div>

<style>
  .chart {
    position: relative;
    width: 100%;
  }
  /* Its height is set, not worked out from its width: while a new width
     is being measured, a height from the old shape would be wrong for a
     moment, and could change the layout around it. */
  svg {
    display: block;
    width: 100%;
    touch-action: none;
    user-select: none;
    border-radius: var(--radius-sm);
  }
  svg:focus {
    outline: none;
  }
  svg:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .grid {
    stroke: var(--grid);
    stroke-width: 1;
  }
  .grid.major {
    stroke: var(--grid-strong);
  }
  .tick {
    fill: var(--muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .curve {
    fill: none;
    stroke-width: 2.5;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .flat-end {
    fill: none;
    stroke-width: 2;
    stroke-dasharray: 4 5;
    opacity: 0.6;
  }
  .jump {
    fill: none;
    stroke-width: 1.5;
    stroke-dasharray: 3 4;
  }
  .cursor {
    stroke: var(--muted);
    stroke-width: 1;
    stroke-dasharray: 2 3;
    pointer-events: none;
  }
  .handle {
    cursor: grab;
    outline: none;
  }
  .dragging,
  .dragging .handle {
    cursor: grabbing;
  }
  .hit {
    fill: transparent;
  }
  .dot {
    stroke: var(--surface);
    stroke-width: 2.5;
    transition: r 0.1s;
  }
  .handle:hover .dot,
  .handle.selected .dot {
    stroke: var(--text);
  }
  .bubble {
    pointer-events: none;
  }
  .bubble rect {
    fill: var(--surface-3);
    stroke: var(--border-strong);
  }
  .bubble text {
    fill: var(--text);
    font-size: 11.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .readout {
    min-height: 18px;
    line-height: 18px;
    text-wrap: balance;
    margin-top: 2px;
    font-size: 12px;
    color: var(--muted);
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
</style>
