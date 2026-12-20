<script lang="ts">
  import { fanControl } from '../../fan-control/client'
  import { studio } from '../../studio/studio.svelte'
  import Icon from '../controls/Icon.svelte'

  const FAN_CONTROL = 'https://github.com/wiiznokes/fan-control'
</script>

<div class="welcome">
  <div class="card">
    <span class="logo"><Icon name="curve" size={30} stroke={2} /></span>
    <h1>Fan Control Studio</h1>
    {#if studio.loadError}
      <p class="error">{studio.loadError}</p>
    {:else}
      <p>
        This is an editor for <strong>fan-control</strong>'s configurations, and fan-control was not found on this computer.
        Install it, run it once, then look again.
      </p>
    {/if}
    <div class="buttons">
      <button class="btn" onclick={() => fanControl.openUrl(FAN_CONTROL)}><Icon name="link" size={15} /> Get fan-control</button>
      <button class="btn primary" onclick={() => studio.redetect()}><Icon name="refresh" size={15} /> Look again</button>
    </div>
    <p class="fine">
      It works with the fan-control that is running. When none is, it looks for the Windows installer, a
      <code>fan-control</code> on the <code>PATH</code>, or the Flatpak <code>io.github.wiiznokes.fan-control</code>.
    </p>
  </div>
</div>

<style>
  .welcome {
    display: grid;
    place-items: center;
    height: 100%;
    padding: 24px;
  }
  .card {
    max-width: 480px;
    padding: 34px 34px 26px;
    border: 1px solid var(--border);
    border-radius: 16px;
    background: var(--surface);
    text-align: center;
  }
  .logo {
    display: inline-grid;
    place-items: center;
    width: 56px;
    height: 56px;
    border-radius: 16px;
    background: linear-gradient(135deg, var(--accent), #8b6cff);
    color: #fff;
  }
  h1 {
    margin: 14px 0 8px;
    font-size: 21px;
  }
  p {
    color: var(--text-2);
  }
  .error {
    color: var(--danger);
  }
  .buttons {
    display: flex;
    justify-content: center;
    gap: 10px;
    margin: 18px 0 8px;
  }
  .fine {
    font-size: 12px;
    color: var(--muted);
  }
  code {
    font-family: var(--mono);
    font-size: 11.5px;
  }
</style>
