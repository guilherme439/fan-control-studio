<script lang="ts">
  // Things about fan-control worth knowing before trusting the configuration.

  import { studio } from '../../studio/studio.svelte'
  import Icon from '../controls/Icon.svelte'

  const status = $derived(studio.status)
  const installation = $derived(studio.installation)
</script>

<div class="banners">
  {#if status && !status.hardware}
    <div class="banner info">
      <Icon name="chip" />
      <div class="text">
        <strong>fan-control has not listed your hardware yet.</strong>
        The editor needs that list to offer your fans and sensors. fan-control writes it on request; nothing else is read.
        {#if status.hardwareError}<br /><span class="detail">{status.hardwareError}</span>{/if}
      </div>
      <button class="btn primary small" onclick={() => studio.readHardware()}>Read hardware</button>
    </div>
  {/if}

  {#if status?.allControlsDisabled}
    <div class="banner warn">
      <Icon name="warning" />
      <div class="text">
        <strong>fan-control's “Disable all controls” is on.</strong> It drives no fan, whatever the configuration says. Turn it off
        in fan-control's settings.
      </div>
    </div>
  {/if}

  {#if status?.running && !status.reloadsConfig}
    <div class="banner warn">
      <Icon name="warning" />
      <div class="text">
        <strong>fan-control's “Reload config on file change” is off.</strong> It does not notice what you save here until it
        restarts. Turn it on in fan-control's settings.
      </div>
    </div>
  {/if}

  {#if status?.hasCachedConfig}
    <div class="banner warn">
      <Icon name="warning" />
      <div class="text">
        <strong>fan-control kept unsaved changes from its own window.</strong>
        {#if status.running}
          It started with those, and keeps them over what you save here until you save them there, or select the configuration
          there again.
        {:else}
          When it starts, it uses those instead of the saved{status.currentConfig ? ` “${status.currentConfig}”` : ' configuration'}.
        {/if}
      </div>
      {#if !status.running}
        <button class="btn small" onclick={() => studio.clearCachedConfig()}>Discard them</button>
      {/if}
    </div>
  {/if}

  {#if installation?.kind === 'windows' && status && !status.cacheDirExists}
    <div class="banner warn">
      <Icon name="warning" />
      <div class="text">
        <strong>fan-control may not start.</strong> On Windows, fan-control 26.01 stops at startup when its cache folder is missing,
        and does not create it. <span class="detail">{installation.cacheDir}</span>
      </div>
      <button class="btn small" onclick={() => studio.createCacheDir()}>Create the folder</button>
    </div>
  {/if}

  {#if studio.errors.length > 0}
    <div class="banner error">
      <Icon name="error" />
      <div class="text">
        <strong>fan-control could not load this configuration as it is.</strong>
        {studio.errors[0].message}{studio.errors.length > 1 ? ` (and ${studio.errors.length - 1} more)` : ''}
      </div>
    </div>
  {/if}
</div>

<style>
  .banners {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .banners:empty {
    display: none;
  }
  .banner {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 14px;
    border: 1px solid;
    border-radius: var(--radius);
    font-size: 13px;
  }
  .banner.info {
    border-color: color-mix(in srgb, var(--accent) 35%, transparent);
    background: var(--accent-soft);
  }
  .banner.info > :global(svg) {
    color: var(--accent);
  }
  .banner.warn {
    border-color: color-mix(in srgb, var(--warn) 35%, transparent);
    background: var(--warn-soft);
  }
  .banner.warn > :global(svg) {
    color: var(--warn);
  }
  .banner.error {
    border-color: color-mix(in srgb, var(--danger) 40%, transparent);
    background: var(--danger-soft);
  }
  .banner.error > :global(svg) {
    color: var(--danger);
  }
  .text {
    flex: 1;
    color: var(--text-2);
  }
  .text strong {
    color: var(--text);
    font-weight: 600;
  }
  .detail {
    font-family: var(--mono);
    font-size: 11.5px;
    color: var(--muted);
  }
</style>
