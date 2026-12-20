<script lang="ts">
  import { studio } from '../lib/studio.svelte'
  import { CARD_SIZES, view } from '../lib/view.svelte'
  import Icon from './Icon.svelte'
  import Menu, { type MenuEntry } from './Menu.svelte'
  import Popover from './Popover.svelte'

  let viewButton = $state<HTMLButtonElement>()
  let viewOpen = $state(false)

  const configMenu: MenuEntry[] = $derived([
    { label: 'New configuration…', icon: 'plus', onclick: () => studio.newConfig() },
    { label: 'Duplicate…', icon: 'copy', disabled: !studio.config, onclick: () => studio.duplicateConfig() },
    { label: 'Rename…', icon: 'edit', disabled: !studio.config, onclick: () => studio.renameConfig() },
    { label: 'Delete', icon: 'trash', danger: true, disabled: !studio.config, onclick: () => studio.deleteConfig() },
    'separator',
    { label: 'Read hardware from fan-control', icon: 'refresh', onclick: () => studio.refreshHardware() },
    { label: 'Open the configuration folder', icon: 'folder', onclick: () => studio.openFolder('config') },
    { label: 'Open the backups folder', icon: 'folder', onclick: () => studio.openFolder('backups') },
  ])

  /** What the main button does, said plainly. */
  const applyLabel = $derived(
    studio.isActive ? (studio.dirty ? 'Save & Apply' : 'Apply') : studio.dirty ? 'Save & Use' : 'Use this configuration',
  )
  const applyHint = $derived(
    studio.running
      ? 'Saves, and restarts fan-control with this configuration'
      : 'Saves, and makes this the configuration fan-control loads when it starts',
  )
</script>

<header class="bar">
  <div class="brand">
    <span class="logo"><Icon name="curve" size={17} stroke={2.2} /></span>
    <span class="title">Fan Control Studio</span>
  </div>

  <button
    bind:this={viewButton}
    class="btn ghost view-button"
    title="View options"
    aria-label="View options"
    aria-haspopup="dialog"
    aria-expanded={viewOpen}
    onclick={() => (viewOpen = !viewOpen)}
  >
    <Icon name="layout" />
    <span class="view-word">View</span>
  </button>

  {#if (studio.env?.installations.length ?? 0) > 1}
    <select
      class="field install"
      aria-label="fan-control installation"
      value={studio.installId}
      onchange={(e) => studio.switchInstall(e.currentTarget.value)}
    >
      {#each studio.env!.installations as i (i.id)}
        <option value={i.id}>{i.label}{i.version ? ` ${i.version}` : ''}</option>
      {/each}
    </select>
  {/if}

  <div class="config">
    <div class="picker">
      <select
        class="field"
        aria-label="Configuration"
        value={studio.configName ?? ''}
        disabled={studio.configs.length === 0}
        onchange={(e) => {
          const select = e.currentTarget
          const name = select.value
          select.value = studio.configName ?? ''
          void studio.switchConfig(name)
        }}
      >
        {#if studio.configs.length === 0}<option value="">No configurations</option>{/if}
        {#each studio.configs as c (c.name)}
          <option value={c.name} disabled={!!c.error} title={c.error ?? ''}>
            {c.name}{c.name === studio.activeConfig ? '  ·  in use' : ''}{c.error ? '  ·  cannot open' : ''}
          </option>
        {/each}
      </select>
      <Menu label="Configuration actions" items={configMenu} align="left" />
    </div>
    {#if studio.dirty}<span class="unsaved" title="Unsaved changes">Unsaved</span>{/if}
  </div>

  <div class="spacer"></div>

  <div class="status" aria-live="polite">
    {#if studio.busy}
      <span class="spinner"></span><span>{studio.busy}…</span>
    {:else if studio.install}
      <span class="state" class:on={studio.running}></span>
      <span>
        fan-control {studio.install.version ?? ''}
        {studio.running ? 'running' : 'not running'}
      </span>
      {#if !studio.running && studio.install.launch}
        <button class="btn small ghost" onclick={() => studio.startFanControl()}><Icon name="play" size={13} /> Start</button>
      {/if}
    {/if}
  </div>

  <div class="actions">
    <button class="btn icon ghost" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={studio.past.length === 0} onclick={() => studio.undo()}>
      <Icon name="undo" />
    </button>
    <button class="btn icon ghost" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={studio.future.length === 0} onclick={() => studio.redo()}>
      <Icon name="redo" />
    </button>
    <button class="btn" title="Save (Ctrl+S)" disabled={!studio.dirty || !!studio.busy} onclick={() => studio.save()}>
      <Icon name="save" size={15} /> Save
    </button>
    <button class="btn primary" title={applyHint} disabled={!studio.config || !!studio.busy || studio.errors.length > 0} onclick={() => studio.apply()}>
      <Icon name="check" size={15} />
      {applyLabel}
    </button>
  </div>
</header>

<Popover anchor={viewButton} bind:open={viewOpen} width={260} label="View options">
  <div class="view">
    <div class="view-title">View</div>
    <div class="option">
      <span class="label">Card size</span>
      <div class="segmented" role="radiogroup" aria-label="Card size">
        {#each CARD_SIZES as size (size.id)}
          <button role="radio" aria-checked={view.cardSize === size.id} class:on={view.cardSize === size.id} title={size.label} onclick={() => (view.cardSize = size.id)}>
            {size.id}
          </button>
        {/each}
      </div>
    </div>
  </div>
</Popover>

<style>
  .bar {
    display: flex;
    align-items: center;
    gap: 14px;
    height: 56px;
    padding: 0 16px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 9px;
    padding-right: 6px;
  }
  .logo {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 8px;
    background: linear-gradient(135deg, var(--accent), #8b6cff);
    color: #fff;
  }
  .title {
    font-weight: 700;
    font-size: 15px;
    letter-spacing: -0.01em;
    white-space: nowrap;
  }
  .config {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  /* The configuration list and its actions, as one bordered control. */
  .picker {
    display: flex;
    align-items: center;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .picker:hover {
    border-color: var(--muted);
  }
  .picker:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }
  .picker select {
    width: clamp(170px, 18vw, 240px);
    border: none;
    background: transparent;
    font-weight: 550;
  }
  .picker select:focus {
    box-shadow: none;
  }
  .picker :global(.menu > .btn) {
    height: 30px;
    border: none;
    border-left: 1px solid var(--border);
    border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  }
  .install {
    width: 190px;
  }
  .unsaved {
    font-size: 12px;
    color: var(--warn);
    background: var(--warn-soft);
    padding: 2px 8px;
    border-radius: 999px;
  }
  .spacer {
    flex: 1;
  }
  .status {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--text-2);
    white-space: nowrap;
  }
  .state {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--muted);
  }
  .state.on {
    background: var(--ok);
    box-shadow: 0 0 0 3px var(--ok-soft);
  }
  .spinner {
    width: 14px;
    height: 14px;
    border: 2px solid var(--border-strong);
    border-top-color: var(--accent);
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .view {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
  }
  .view-title {
    font-size: 11px;
    font-weight: 650;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .option {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .segmented {
    display: flex;
    padding: 2px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .segmented button {
    flex: 1;
    height: 26px;
    border: 0;
    border-radius: 5px;
    background: none;
    color: var(--text-2);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .segmented button:hover:not(.on) {
    background: var(--surface-3);
  }
  .segmented button.on {
    background: var(--accent);
    color: #fff;
  }
  .view-button {
    padding: 0 10px;
    color: var(--text-2);
  }
  /* A smaller window: the logo stands for the name, and the view button
     for its word, so the buttons fit. */
  @media (max-width: 1180px) {
    .title,
    .view-word {
      display: none;
    }
    .view-button {
      width: 32px;
      padding: 0;
    }
    .bar {
      gap: 10px;
    }
  }
</style>
