<script lang="ts">
  import { getCurrentWindow } from '@tauri-apps/api/window'
  import { onMount } from 'svelte'
  import Banners from './components/Banners.svelte'
  import CurvesPanel from './components/CurvesPanel.svelte'
  import DialogHost from './components/DialogHost.svelte'
  import FansPanel from './components/FansPanel.svelte'
  import Icon from './components/Icon.svelte'
  import SourcesPanel from './components/SourcesPanel.svelte'
  import Toasts from './components/Toasts.svelte'
  import TopBar from './components/TopBar.svelte'
  import Welcome from './components/Welcome.svelte'
  import { dialogs } from './lib/dialogs.svelte'
  import { studio } from './lib/studio.svelte'

  let ready = $state(false)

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
        <div class="columns">
          <aside>
            <FansPanel />
            <SourcesPanel />
          </aside>
          <div class="center">
            <CurvesPanel />
          </div>
        </div>
      {:else}
        <div class="none">
          <Icon name="fan" size={44} stroke={1.3} />
          <h2>No configuration yet</h2>
          <p class="muted">A configuration tells fan-control which fans follow which curves. Start one with every fan output fan-control lists.</p>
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
  .columns {
    flex: 1;
    display: grid;
    grid-template-columns: 340px 1fr;
    gap: 16px;
    min-height: 0;
  }
  aside,
  .center {
    min-height: 0;
    overflow-y: auto;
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
