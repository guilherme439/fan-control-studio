<script lang="ts">
  import { studio } from '../lib/studio.svelte'
  import Icon from './Icon.svelte'
</script>

<div class="toasts" aria-live="polite">
  {#each studio.toasts as t (t.id)}
    <div class="toast {t.tone}">
      <Icon name={t.tone === 'error' ? 'error' : t.tone === 'success' ? 'check' : 'info'} />
      <span class="message">{t.message}</span>
      {#if t.action}
        <button
          class="btn small"
          onclick={() => {
            t.action!.run()
            studio.dismiss(t.id)
          }}>{t.action.label}</button
        >
      {/if}
      <button class="close" aria-label="Dismiss" onclick={() => studio.dismiss(t.id)}><Icon name="x" size={14} /></button>
    </div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    right: 18px;
    bottom: 18px;
    z-index: 60;
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: min(440px, calc(100vw - 36px));
  }
  .toast {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 10px 10px 14px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    background: var(--surface-2);
    box-shadow: var(--shadow);
    animation: rise 0.18s ease-out;
  }
  .toast.success > :global(svg:first-child) {
    color: var(--ok);
  }
  .toast.error > :global(svg:first-child) {
    color: var(--danger);
  }
  .toast.info > :global(svg:first-child) {
    color: var(--accent);
  }
  .message {
    flex: 1;
    font-size: 13px;
  }
  .close {
    display: inline-flex;
    padding: 4px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--muted);
    cursor: pointer;
  }
  .close:hover {
    color: var(--text);
    background: var(--surface-3);
  }
  @keyframes rise {
    from {
      transform: translateY(8px);
      opacity: 0;
    }
  }
</style>
