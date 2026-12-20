<script lang="ts">
  import { dialogs } from '../../studio/dialogs.svelte'

  const d = $derived(dialogs.current)
  let text = $state('')
  let problem = $derived(d?.type === 'prompt' ? d.validate(text) : null)
  let touched = $state(false)
  let input = $state<HTMLInputElement>()

  $effect(() => {
    if (d?.type === 'prompt') {
      text = d.initial
      touched = false
      queueMicrotask(() => input?.select())
    }
  })

  /** The button Enter presses: the last one, unless one of them destroys
   * something, and then the safe way out. */
  const defaultChoice = $derived.by(() => {
    if (d?.type !== 'choice') return -1
    if (!d.choices.some((c) => c.tone === 'danger')) return d.choices.length - 1
    const cancel = d.choices.findIndex((c) => c.value === 'cancel')
    return cancel >= 0 ? cancel : 0
  })

  /** Focuses the default button when the dialog opens. */
  function focusIf(node: HTMLElement, yes: boolean) {
    if (yes) queueMicrotask(() => node.focus())
  }

  function dismiss() {
    d?.resolve(null)
  }

  function submit(e: SubmitEvent) {
    e.preventDefault()
    touched = true
    if (d?.type === 'prompt' && !problem) d.resolve(text)
  }
</script>

<svelte:window onkeydown={(e) => d && e.key === 'Escape' && dismiss()} />

{#if d}
  <div class="backdrop" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && dismiss()}>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <h2 id="dialog-title">{d.title}</h2>
      {#if d.type === 'choice'}
        <p>{d.message}</p>
        <div class="buttons">
          {#each d.choices as c, i (c.value)}
            <button
              class="btn {c.tone === 'primary' ? 'primary' : c.tone === 'danger' ? 'danger' : ''}"
              use:focusIf={i === defaultChoice}
              onclick={() => d.resolve(c.value)}>{c.label}</button
            >
          {/each}
        </div>
      {:else}
        <form onsubmit={submit}>
          {#if d.message}<p>{d.message}</p>{/if}
          <label>
            <span class="label">{d.label}</span>
            <input class="field" bind:this={input} bind:value={text} oninput={() => (touched = true)} spellcheck="false" />
          </label>
          <p class="problem" class:shown={touched && problem}>{touched && problem ? problem : ' '}</p>
          <div class="buttons">
            <button type="button" class="btn" onclick={dismiss}>Cancel</button>
            <button type="submit" class="btn primary" disabled={!!problem}>{d.confirmLabel}</button>
          </div>
        </form>
      {/if}
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: grid;
    place-items: center;
    background: rgb(0 0 0 / 0.45);
    animation: fade 0.12s;
  }
  .dialog {
    width: min(460px, calc(100vw - 40px));
    padding: 20px 22px 18px;
    border: 1px solid var(--border-strong);
    border-radius: 14px;
    background: var(--surface);
    box-shadow: var(--shadow);
  }
  h2 {
    margin: 0 0 8px;
    font-size: 16px;
  }
  p {
    margin: 0 0 14px;
    color: var(--text-2);
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  label .field {
    height: 34px;
  }
  .problem {
    min-height: 18px;
    margin: 6px 0 10px;
    font-size: 12.5px;
    color: var(--danger);
  }
  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
</style>
