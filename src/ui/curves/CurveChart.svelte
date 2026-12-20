<script lang="ts" module>
  let nextId = 0
</script>

<script lang="ts">
  // A curve drawn as fan-control runs it, edited by dragging.
  //
  // Points: double-click to add one, right-click (or Delete) to remove one.
  // A line: its two ends. Two speeds: the idle and load points. A fixed
  // speed: one level. Arrow keys move the selected handle, Shift for steps
  // of 5.

  import type { Curve, Point } from '../../studio/config'
  import { studio } from '../../studio/studio.svelte'
  import { chartRange, clamp, handlesOf, lineOf, moveHandle, readoutAt } from './chartShape'

  let {
    curve,
    color,
    selected = $bindable(null),
    caption,
  }: {
    curve: Curve
    color: string
    selected?: number | null
    /** The line under the chart when the pointer is not on it; by default, how to edit it. */
    caption?: string
  } = $props()

  const uid = `chart-${++nextId}`
  /** The margins around the plot, for the axes' labels. */
  const MARGIN = { left: 40, right: 16, top: 14, bottom: 28 }
  const SPEED_TICKS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]

  let width = $state(560)
  const W = $derived(Math.max(300, width))
  /** Taller on a bigger card, within limits, so the chart keeps a pleasant
   * shape at every card size. */
  const H = $derived(Math.round(Math.min(320, Math.max(180, W * 0.58))))
  const plotW = $derived(W - MARGIN.left - MARGIN.right)
  const plotH = $derived(H - MARGIN.top - MARGIN.bottom)

  const range = $derived(chartRange(curve))
  const handles = $derived(handlesOf(curve, range))
  const line = $derived(lineOf(curve, range))
  const twoSpeed = $derived(curve.shape === 'twoSpeed' ? curve : null)

  const x = (temp: number) => MARGIN.left + (clamp(temp, 0, range) / range) * plotW
  const y = (speed: number) => MARGIN.top + (1 - clamp(speed, 0, 100) / 100) * plotH
  const pathOf = (points: Point[]) => points.map((point, i) => `${i ? 'L' : 'M'}${x(point.temp)},${y(point.speed)}`).join(' ')

  const area = $derived.by(() => {
    if (line.length === 0) return ''
    const first = line[0]
    const last = line[line.length - 1]
    const points = [{ temp: 0, speed: first.speed }, ...line, { temp: range, speed: last.speed }]
    return `${pathOf(points)} L${x(range)},${y(0)} L${x(0)},${y(0)} Z`
  })

  const tempTicks = $derived.by(() => {
    const labelEvery = plotW / (range / 10) >= 42 ? 10 : 20
    const ticks: { temp: number; labelled: boolean }[] = []
    for (let temp = 0; temp <= range; temp += 10) ticks.push({ temp, labelled: temp % labelEvery === 0 })
    return ticks
  })

  // Interaction

  let svg: SVGSVGElement
  let dragging = $state<number | null>(null)
  let hoverTemp = $state<number | null>(null)

  /** The chart's temperature and speed under the pointer. */
  function fromPointer(e: PointerEvent | MouseEvent) {
    const box = svg.getBoundingClientRect()
    const px = ((e.clientX - box.left) / box.width) * W
    const py = ((e.clientY - box.top) / box.height) * H
    return {
      temp: Math.round(((px - MARGIN.left) / plotW) * range),
      speed: Math.round((1 - (py - MARGIN.top) / plotH) * 100),
      inside: px >= MARGIN.left - 4 && px <= W - MARGIN.right + 4 && py >= MARGIN.top - 4 && py <= H - MARGIN.bottom + 4,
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
    const pointer = fromPointer(e)
    if (dragging !== null) {
      moveHandle(curve, dragging, pointer.temp, pointer.speed, range)
      return
    }
    hoverTemp = pointer.inside ? clamp(pointer.temp, 0, range) : null
  }

  function endDrag() {
    if (dragging === null) return
    dragging = null
    studio.endGesture()
  }

  function addPoint(e: MouseEvent) {
    if (curve.shape !== 'points') return
    const points = curve.points
    const pointer = fromPointer(e)
    if (!pointer.inside) return
    const temp = clamp(pointer.temp, 0, range)
    if (points.some((point) => point.temp === temp)) return
    studio.edit(() => {
      points.push({ temp, speed: clamp(pointer.speed, 0, 100) })
      points.sort((a, b) => a.temp - b.temp)
    })
    selected = points.findIndex((point) => point.temp === temp)
  }

  function removePoint(key: number) {
    if (curve.shape !== 'points' || curve.points.length <= 1) return
    const points = curve.points
    studio.edit(() => points.splice(key, 1))
    selected = null
  }

  const ARROW_MOVES: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, 1],
    ArrowDown: [0, -1],
  }

  function onKeyDown(e: KeyboardEvent) {
    const handle = handles.find((candidate) => candidate.key === selected)
    if (!handle) return
    if (e.key in ARROW_MOVES) {
      e.preventDefault()
      const step = e.shiftKey ? 5 : 1
      const [tempStep, speedStep] = ARROW_MOVES[e.key]
      studio.edit(() => moveHandle(curve, handle.key, handle.temp + tempStep * step, handle.speed + speedStep * step, range))
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && curve.shape === 'points') {
      e.preventDefault()
      removePoint(handle.key)
    } else if (e.key === 'Escape') {
      selected = null
    }
  }

  /** What the curve does at the hovered temperature. */
  const readout = $derived(hoverTemp === null || dragging !== null ? null : readoutAt(curve, hoverTemp))

  /** The end of an arrow from y1 to y2, stopped short of the handle there. */
  const short = (y1: number, y2: number) => (Math.abs(y2 - y1) < 20 ? y2 : y2 + Math.sign(y1 - y2) * 10)

  /** The handle being dragged, whose value floats beside it. */
  const active = $derived(dragging === null ? null : (handles.find((handle) => handle.key === dragging) ?? null))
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
    {#each SPEED_TICKS as speed (speed)}
      <line x1={MARGIN.left} x2={W - MARGIN.right} y1={y(speed)} y2={y(speed)} class:major={speed % 50 === 0} class="grid" />
      {#if speed % 20 === 0}
        <text x={MARGIN.left - 8} y={y(speed) + 4} class="tick" text-anchor="end">{speed}%</text>
      {/if}
    {/each}
    {#each tempTicks as tick (tick.temp)}
      <line x1={x(tick.temp)} x2={x(tick.temp)} y1={MARGIN.top} y2={H - MARGIN.bottom} class="grid" />
      {#if tick.labelled}
        <text x={x(tick.temp)} y={H - MARGIN.bottom + 18} class="tick" text-anchor="middle">{tick.temp}°</text>
      {/if}
    {/each}

    {#if twoSpeed}
      <!-- Two levels, and the band where it keeps whichever it had -->
      <rect
        x={x(twoSpeed.idle.temp)}
        y={MARGIN.top}
        width={Math.max(0, x(twoSpeed.load.temp) - x(twoSpeed.idle.temp))}
        height={plotH}
        fill={color}
        opacity="0.08"
      />
      <path d="M{x(0)},{y(twoSpeed.idle.speed)} L{x(twoSpeed.load.temp)},{y(twoSpeed.idle.speed)}" class="curve" stroke={color} />
      <path d="M{x(twoSpeed.idle.temp)},{y(twoSpeed.load.speed)} L{x(range)},{y(twoSpeed.load.speed)}" class="curve" stroke={color} />
      <path
        d="M{x(twoSpeed.load.temp)},{y(twoSpeed.idle.speed)} L{x(twoSpeed.load.temp)},{short(y(twoSpeed.idle.speed), y(twoSpeed.load.speed))}"
        class="jump"
        stroke={color}
        marker-end="url(#{uid}-arrow)"
      />
      <path
        d="M{x(twoSpeed.idle.temp)},{y(twoSpeed.load.speed)} L{x(twoSpeed.idle.temp)},{short(y(twoSpeed.load.speed), y(twoSpeed.idle.speed))}"
        class="jump"
        stroke={color}
        marker-end="url(#{uid}-arrow)"
      />
    {:else if line.length > 0}
      <path d={area} fill="url(#{uid}-fill)" />
      {#if line[0].temp > 0}
        <path d="M{x(0)},{y(line[0].speed)} L{x(line[0].temp)},{y(line[0].speed)}" class="flat-end" stroke={color} />
      {/if}
      {#if line[line.length - 1].temp < range}
        <path
          d="M{x(line[line.length - 1].temp)},{y(line[line.length - 1].speed)} L{x(range)},{y(line[line.length - 1].speed)}"
          class="flat-end"
          stroke={color}
        />
      {/if}
      <path d={pathOf(line)} class="curve" stroke={color} />
    {/if}

    <!-- what it does at the hovered temperature -->
    {#if readout}
      <line x1={x(hoverTemp!)} x2={x(hoverTemp!)} y1={MARGIN.top} y2={H - MARGIN.bottom} class="cursor" />
      {#if readout.speed !== null}
        <circle cx={x(hoverTemp!)} cy={y(readout.speed)} r="3.5" fill={color} />
      {/if}
    {/if}

    <!-- handles -->
    {#each handles as handle (handle.key)}
      <g
        class="handle"
        class:selected={selected === handle.key}
        transform="translate({x(handle.temp)},{y(handle.speed)})"
        role="button"
        tabindex="-1"
        aria-label="{handle.label ?? 'Point'} at {handle.temp} °C, {handle.speed} %"
        onpointerdown={(e) => startDrag(e, handle.key)}
        oncontextmenu={(e) => {
          e.preventDefault()
          removePoint(handle.key)
        }}
      >
        <circle r="14" class="hit" />
        <circle r={selected === handle.key ? 7 : 5.5} fill={color} class="dot" />
      </g>
    {/each}

    {#if active}
      {@const ax = x(active.temp)}
      {@const ay = y(active.speed)}
      {@const label = curve.shape === 'fixed' ? `${active.speed} %` : `${active.temp} °C · ${active.speed} %`}
      {@const w = label.length * 6.6 + 14}
      {@const lx = Math.min(Math.max(ax - w / 2, MARGIN.left), W - MARGIN.right - w)}
      {@const ly = ay - 34 < MARGIN.top - 6 ? ay + 14 : ay - 34}
      <g class="bubble" transform="translate({lx},{ly})">
        <rect width={w} height="22" rx="6" />
        <text x={w / 2} y="15" text-anchor="middle">{label}</text>
      </g>
    {/if}
  </svg>
  <div class="readout" aria-live="polite">
    {#if readout}{readout.text}{:else if caption}{caption}{:else if curve.shape === 'points'}Drag points · double-click to add · right-click to remove{:else if curve.shape === 'fixed'}Drag the line up or down{:else}Drag the points{/if}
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
