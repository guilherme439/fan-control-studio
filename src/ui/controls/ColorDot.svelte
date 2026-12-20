<script lang="ts">
  // A curve's color dot. Clicking it offers the other colors.

  import { PALETTE } from '../../preferences/colors'
  import { curveColors } from '../../preferences/curveColors.svelte'
  import Popover from './Popover.svelte'

  let { curve, color }: { curve: string; color: string } = $props()

  let anchor = $state<HTMLButtonElement>()
  let open = $state(false)

  function choose(chosen: string) {
    curveColors.set(curve, chosen)
    open = false
  }
</script>

<button
  bind:this={anchor}
  class="dot-button"
  style:--c={color}
  aria-label="Color of {curve}"
  title="Color of “{curve}”: click to change"
  aria-haspopup="dialog"
  aria-expanded={open}
  onclick={() => (open = !open)}
></button>

<Popover {anchor} bind:open width={200} label="Color of {curve}">
  <div class="picker">
    <div class="title">Color of “{curve}”</div>
    <div class="swatches">
      {#each PALETTE as swatch (swatch)}
        <button
          class="swatch"
          class:on={swatch === color}
          style:--c={swatch}
          aria-label="Use this color"
          aria-pressed={swatch === color}
          onclick={() => choose(swatch)}
        ></button>
      {/each}
    </div>
  </div>
</Popover>

<style>
  .dot-button {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 18px;
    height: 18px;
    margin: 0 -4px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    cursor: pointer;
  }
  .dot-button::after {
    content: '';
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--c);
    transition: transform 0.12s;
  }
  .dot-button:hover::after,
  .dot-button[aria-expanded='true']::after {
    transform: scale(1.35);
  }
  .picker {
    padding: 10px 12px 12px;
  }
  .title {
    margin-bottom: 8px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-2);
  }
  .swatches {
    display: grid;
    grid-template-columns: repeat(5, 26px);
    gap: 8px;
  }
  .swatch {
    width: 26px;
    height: 26px;
    padding: 2px;
    border: 2px solid transparent;
    border-radius: 50%;
    background: var(--c);
    background-clip: content-box;
    cursor: pointer;
  }
  .swatch:hover {
    border-color: var(--border-strong);
  }
  .swatch.on {
    border-color: var(--text);
  }
</style>
