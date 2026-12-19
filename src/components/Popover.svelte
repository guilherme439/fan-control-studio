<script lang="ts">
  // A panel that opens next to the element it belongs to: below it, or
  // above it when there is more room there. It follows the element as the
  // page scrolls, and closes on Escape or a click elsewhere.

  import type { Snippet } from 'svelte'

  let {
    anchor,
    open = $bindable(false),
    width = 360,
    align = 'start',
    label,
    children,
  }: {
    anchor: HTMLElement | undefined
    open?: boolean
    width?: number
    /** Which edge of the element the panel lines up with. */
    align?: 'start' | 'end'
    label: string
    children: Snippet
  } = $props()

  let panel = $state<HTMLDivElement>()
  let place = $state({ left: 0, top: 0 as number | null, bottom: null as number | null, maxHeight: 400, width: 360 })

  function position() {
    if (!anchor) return
    const r = anchor.getBoundingClientRect()
    const w = Math.min(width, window.innerWidth - 16)
    const below = window.innerHeight - r.bottom - 12
    const above = r.top - 12
    const downwards = below >= 360 || below >= above
    place = {
      left: Math.min(Math.max(8, align === 'end' ? r.right - w : r.left), window.innerWidth - w - 8),
      top: downwards ? r.bottom + 4 : null,
      bottom: downwards ? null : window.innerHeight - r.top + 4,
      maxHeight: Math.max(160, downwards ? below : above),
      width: w,
    }
  }

  $effect(() => {
    if (!open) return
    position()
    const update = () => position()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  })

  function onPointerDown(e: PointerEvent) {
    if (!open) return
    const target = e.target as Node
    if (panel?.contains(target) || anchor?.contains(target)) return
    open = false
  }
</script>

<svelte:window onpointerdown={onPointerDown} onkeydown={(e) => open && e.key === 'Escape' && (open = false)} />

{#if open}
  <div
    bind:this={panel}
    class="popover"
    role="dialog"
    aria-label={label}
    style:left="{place.left}px"
    style:top={place.top === null ? null : `${place.top}px`}
    style:bottom={place.bottom === null ? null : `${place.bottom}px`}
    style:max-height="{place.maxHeight}px"
    style:width="{place.width}px"
  >
    {@render children()}
  </div>
{/if}

<style>
  .popover {
    position: fixed;
    z-index: 40;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    background: var(--surface-2);
    box-shadow: var(--shadow);
    animation: appear 0.1s ease-out;
  }
  @keyframes appear {
    from {
      opacity: 0;
      transform: translateY(-3px);
    }
  }
</style>
