<script lang="ts" module>
  import type { IconName } from './Icon.svelte'

  export interface MenuItem {
    label: string
    icon?: IconName
    hint?: string
    danger?: boolean
    disabled?: boolean
    onclick: () => void
  }
  export type MenuEntry = MenuItem | 'separator' | { heading: string }
</script>

<script lang="ts">
  import Icon from './Icon.svelte'

  let {
    items,
    label,
    icon = 'more',
    text,
    variant = 'ghost',
    small = false,
    align = 'right',
    disabled = false,
  }: {
    items: MenuEntry[]
    label: string
    icon?: IconName | null
    text?: string
    variant?: 'ghost' | 'primary' | 'plain'
    small?: boolean
    align?: 'left' | 'right'
    disabled?: boolean
  } = $props()

  let open = $state(false)
  /** Leave room for icons only in a menu that has some. */
  const withIcons = $derived(items.some((e) => typeof e === 'object' && 'label' in e && !!e.icon))
  let root: HTMLDivElement

  function onWindowPointer(e: PointerEvent) {
    if (open && !root.contains(e.target as Node)) open = false
  }
</script>

<svelte:window onpointerdown={onWindowPointer} onkeydown={(e) => e.key === 'Escape' && (open = false)} />

<div class="menu" bind:this={root}>
  <button
    class="btn {variant === 'plain' ? '' : variant}"
    class:icon={!text}
    class:small
    aria-label={label}
    title={label}
    aria-haspopup="menu"
    aria-expanded={open}
    {disabled}
    onclick={() => (open = !open)}
  >
    {#if icon}<Icon name={icon} />{/if}
    {#if text}<span>{text}</span>{/if}
  </button>
  {#if open}
    <div class="list {align}" role="menu">
      {#each items as entry, i (i)}
        {#if entry === 'separator'}
          <hr />
        {:else if 'heading' in entry}
          <div class="heading">{entry.heading}</div>
        {:else}
          <button
            role="menuitem"
            class:danger={entry.danger}
            disabled={entry.disabled}
            onclick={() => {
              open = false
              entry.onclick()
            }}
          >
            {#if entry.icon}<Icon name={entry.icon} />{:else if withIcons}<span class="spacer"></span>{/if}
            <span class="text">{entry.label}</span>
            {#if entry.hint}<span class="hint">{entry.hint}</span>{/if}
          </button>
        {/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  .menu {
    position: relative;
    display: inline-flex;
  }
  .list {
    position: absolute;
    top: calc(100% + 4px);
    z-index: 30;
    min-width: 220px;
    max-width: 360px;
    max-height: min(420px, 70vh);
    overflow-y: auto;
    padding: 5px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    background: var(--surface-2);
    box-shadow: var(--shadow);
  }
  .list.right {
    right: 0;
  }
  .list.left {
    left: 0;
  }
  button[role='menuitem'] {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    padding: 7px 9px;
    border: 0;
    border-radius: 6px;
    background: none;
    text-align: left;
    cursor: pointer;
  }
  button[role='menuitem']:hover:not(:disabled) {
    background: var(--surface-3);
  }
  button[role='menuitem']:disabled {
    opacity: 0.45;
    cursor: default;
  }
  button.danger {
    color: var(--danger);
  }
  .spacer {
    width: 16px;
    flex: none;
  }
  .text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hint {
    color: var(--muted);
    font-size: 12px;
    white-space: nowrap;
  }
  hr {
    margin: 5px 4px;
    border: 0;
    border-top: 1px solid var(--border);
  }
  .heading {
    padding: 8px 9px 4px;
    font-size: 11px;
    font-weight: 650;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--muted);
  }
</style>
