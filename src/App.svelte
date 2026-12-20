<script lang="ts">
  import { getCurrentWindow } from '@tauri-apps/api/window'
  import { onMount } from 'svelte'
  import Banners from './components/Banners.svelte'
  import CurvesPanel from './components/CurvesPanel.svelte'
  import DialogHost from './components/DialogHost.svelte'
  import FansPanel from './components/FansPanel.svelte'
  import Icon from './components/Icon.svelte'
  import TemperaturesView from './components/TemperaturesView.svelte'
  import Toasts from './components/Toasts.svelte'
  import TopBar from './components/TopBar.svelte'
  import Welcome from './components/Welcome.svelte'
  import { configKey, curveColors } from './lib/curveColors.svelte'
  import { dialogs } from './lib/dialogs.svelte'
  import { behaviors } from './lib/model'
  import { studio } from './lib/studio.svelte'

  let ready = $state(false)

  // Curves keep their colors: new ones get theirs as they appear, before
  // they are drawn.
  $effect.pre(() => {
    curveColors.track(
      configKey(studio.installId, studio.configName),
      studio.config ? behaviors(studio.config).map((b) => b.item.name) : [],
    )
  })

  /** Problems with temperatures, shown on their tab. */
  const temperatureIssues = $derived(studio.issues.filter((i) => i.kind === 'Temp' || i.kind === 'CustomTemp'))

  onMount(() => {
    studio.init().finally(() => (ready = true))

    // Ask before closing with unsaved changes.
    const window = getCurrentWindow()
    const unlisten = window.onCloseRequested(async (event) => {
      if (!studio.dirty) return
      event.preventDefault()
      if (await studio.settleUnsaved()) await window.destroy()
    })

    // Notice fan-control starting or stopping, and new configurations.
    const poll = setInterval(() => {
      if (!studio.busy && document.visibilityState === 'visible') studio.refreshInfo().catch(() => {})
    }, 5000)

    return () => {
      unlisten.then((f) => f())
      clearInterval(poll)
    }
  })

  function onKeyDown(e: KeyboardEvent) {
    if (dialogs.current) return
    const mod = e.ctrlKey || e.metaKey
    if (!mod) return
    const key = e.key.toLowerCase()
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement
    if (key === 's') {
      e.preventDefault()
      if (e.shiftKey) void studio.apply()
      else if (studio.dirty) void studio.save()
    } else if (!typing && key === 'z' && !e.shiftKey) {
      e.preventDefault()
      studio.undo()
    } else if (!typing && (key === 'y' || (key === 'z' && e.shiftKey))) {
      e.preventDefault()
      studio.redo()
    }
  }
</script>

<svelte:window onkeydown={onKeyDown} />

{#if !ready}
  <div class="loading"></div>
{:else if !studio.install}
  <Welcome />
{:else}
  <div class="app">
    <TopBar />
    <main>
      <Banners />
      {#if studio.config}
        <nav class="tabs" aria-label="Views">
          <button class="tab" class:on={studio.view === 'curves'} aria-current={studio.view === 'curves' ? 'page' : undefined} onclick={() => (studio.view = 'curves')}>
            <Icon name="curve" size={16} /> Fans &amp; Curves
          </button>
          <button
            class="tab"
            class:on={studio.view === 'temperatures'}
            aria-current={studio.view === 'temperatures' ? 'page' : undefined}
            onclick={() => (studio.view = 'temperatures')}
          >
            <Icon name="flame" size={17} stroke={1.7} /> Temperatures &amp; Sensors
            {#if temperatureIssues.length}
              <span class="count warn" title="{temperatureIssues.length} {temperatureIssues.length === 1 ? 'problem' : 'problems'} with temperatures">
                <Icon name="warning" size={12} />{temperatureIssues.length}
              </span>
            {/if}
          </button>
        </nav>
        {#if studio.view === 'temperatures'}
          <div class="view">
            <TemperaturesView />
          </div>
        {:else}
          <div class="columns">
            <aside>
              <FansPanel />
            </aside>
            <div class="center">
              <CurvesPanel />
            </div>
          </div>
        {/if}
      {:else}
        <div class="none">
          <Icon name="fan" size={44} stroke={1.3} />
          <h2>No configuration yet</h2>
          <p class="muted">A configuration tells fan-control which curve sets each fan's speed. Start one with every fan output fan-control lists.</p>
          <button class="btn primary" onclick={() => studio.newConfig()}><Icon name="plus" /> New configuration</button>
        </div>
      {/if}
    </main>
  </div>
{/if}

<DialogHost />
<Toasts />

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  main {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
    padding: 14px 16px 0;
  }
  .tabs {
    display: flex;
    gap: 2px;
    margin: -4px 0 -4px;
    border-bottom: 1px solid var(--border);
  }
  .tab {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 36px;
    padding: 0 12px;
    margin-bottom: -1px;
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--muted);
    font-weight: 550;
    cursor: pointer;
  }
  .tab:hover {
    color: var(--text-2);
  }
  .tab.on {
    color: var(--text);
    border-bottom-color: var(--accent);
  }
  .tab .count {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--surface-2);
    font-size: 11.5px;
    font-weight: 500;
    color: var(--muted);
  }
  .tab .count.warn {
    background: var(--warn-soft);
    color: var(--warn);
  }
  .view {
    flex: 1;
    min-height: 0;
  }
  .columns {
    flex: 1;
    display: grid;
    /* The fan list gives up some width on smaller windows, so the curves
       keep two columns. */
    grid-template-columns: clamp(250px, 22vw, 340px) 1fr;
    gap: 16px;
    min-height: 0;
  }
  aside,
  .center {
    min-height: 0;
    overflow-y: auto;
    /* Room for the scrollbar is kept whether it shows or not. Otherwise its
       appearing narrows the column, which can change the layout enough to
       make it disappear again, over and over. */
    scrollbar-gutter: stable;
    padding-bottom: 24px;
  }
  aside {
    display: flex;
    flex-direction: column;
    gap: 22px;
    padding-right: 4px;
  }
  .center {
    padding-right: 4px;
  }
  .none {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    margin: 80px auto;
    max-width: 420px;
    text-align: center;
    color: var(--muted);
  }
  .none h2 {
    margin: 8px 0 0;
    color: var(--text);
    font-size: 18px;
  }
  .none p {
    margin: 0 0 10px;
  }
  .loading {
    height: 100%;
  }
</style>
