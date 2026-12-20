<script lang="ts">
  // An item's name, edited in place. Renaming also renames every link to it.

  import { curveColors } from '../lib/curveColors.svelte'
  import { curveOrder } from '../lib/curveOrder.svelte'
  import { isNameTaken, renameNode, type NodeRef } from '../lib/model'
  import { studio } from '../lib/studio.svelte'

  let { value, nodeRef, label, strong = false }: { value: string; nodeRef: NodeRef; label: string; strong?: boolean } = $props()

  let draft = $derived(value)
  let input: HTMLInputElement

  function commit() {
    const name = draft.trim()
    if (!name || name === value) {
      draft = value
      return
    }
    if (studio.config && isNameTaken(studio.config, name, nodeRef)) {
      studio.toast('error', `"${name}" is already the name of something else in this configuration.`)
      draft = value
      return
    }
    if (['Graph', 'Linear', 'Target', 'Flat'].includes(nodeRef.kind)) {
      curveColors.rename(value, name)
      curveOrder.rename(studio.editorKey, value, name)
    }
    studio.edit((c) => renameNode(c, nodeRef, name))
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
