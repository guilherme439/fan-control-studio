<script lang="ts">
  // An item's name, edited in place. Renaming also renames every link to it.

  import { curveColors } from '../../preferences/curveColors.svelte'
  import { curveOrder } from '../../preferences/curveOrder.svelte'
  import type { ItemRef } from '../../studio/config'
  import { isNameTaken, rename } from '../../studio/names'
  import { studio } from '../../studio/studio.svelte'
  import { toasts } from '../../studio/toasts.svelte'

  let { value, item, label, strong = false }: { value: string; item: ItemRef; label: string; strong?: boolean } = $props()

  let draft = $derived(value)
  let input: HTMLInputElement

  function commit() {
    const name = draft.trim()
    if (!name || name === value) {
      draft = value
      return
    }
    if (studio.config && isNameTaken(studio.config, name, item)) {
      toasts.show('error', `"${name}" is already the name of something else in this configuration.`)
      draft = value
      return
    }
    if (item.list === 'curves') {
      curveColors.rename(value, name)
      curveOrder.rename(studio.configName, value, name)
    }
    studio.edit((config) => rename(config, item, name))
  }
</script>

<input
  bind:this={input}
  class="name"
  class:strong
  aria-label={label}
  title={value}
  data-tip-overflow
  spellcheck="false"
  bind:value={draft}
  onblur={commit}
  onkeydown={(e) => {
    if (e.key === 'Enter') input.blur()
    if (e.key === 'Escape') {
      draft = value
      input.blur()
    }
  }}
/>

<style>
  .name {
    flex: 1;
    min-width: 0;
    height: 28px;
    padding: 0 6px;
    margin-left: -6px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    font-weight: 550;
    text-overflow: ellipsis;
  }
  .name.strong {
    font-size: 15px;
    font-weight: 650;
  }
  .name:hover {
    border-color: var(--border);
  }
  .name:focus {
    border-color: var(--accent);
    background: var(--surface);
    outline: none;
  }
</style>
