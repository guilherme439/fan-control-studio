<script lang="ts">
  // One combined temperature (fan-control's CustomTemp): how it combines,
  // and which sensors.

  import { untrack } from 'svelte'
  import { emptyConfig, removeNode } from '../lib/model'
  import { revealAs } from '../lib/reveal.svelte'
  import { studio } from '../lib/studio.svelte'
  import { COMBINE_KINDS, choiceKey, describeSource, temperatureUsers, useChoice, type SensorChoice } from '../lib/temperatures'
  import type { CustomTemp } from '../lib/types'
  import { issuesFor } from '../lib/validate'
  import Icon from './Icon.svelte'
  import NameField from './NameField.svelte'
  import SensorChecklist from './SensorChecklist.svelte'

  let { item, index }: { item: CustomTemp; index: number } = $props()

  // A new one opens with its sensor list showing.
  let choosing = $state(untrack(() => item.inputs.length === 0))

  const config = $derived(studio.config ?? emptyConfig())
  const users = $derived(temperatureUsers(config, item.name))
  const issues = $derived(issuesFor(studio.issues, 'CustomTemp', index))

  const isChecked = (choice: SensorChoice) => 'temp' in choice && item.inputs.includes(choice.temp)

  function toggle(choice: SensorChoice, on: boolean) {
    studio.edit((c) => {
      const custom = c.CustomTemp[index]
      if (on) {
        const name = useChoice(c, choice)
        if (!custom.inputs.includes(name)) custom.inputs.push(name)
      } else if ('temp' in choice) {
        custom.inputs = custom.inputs.filter((n) => n !== choice.temp)
      }
    })
  }

  function remove() {
    const name = item.name
    studio.edit((c) => removeNode(c, { kind: 'CustomTemp', index }))
    studio.toast('info', `Removed "${name}".`, { label: 'Undo', run: () => studio.undo() })
  }
</script>

<article class="card" {@attach revealAs('temperature', item.name)}>
  <header>
    <Icon name="combine" size={16} />
    <NameField value={item.name} nodeRef={{ kind: 'CustomTemp', index }} label="Combined temperature name" strong />
    <button class="btn icon small ghost" aria-label="Remove {item.name}" title="Remove" onclick={remove}><Icon name="trash" size={15} /></button>
  </header>

  <div class="segmented" role="radiogroup" aria-label="How to combine">
    {#each COMBINE_KINDS as k (k.kind)}
      <button
        role="radio"
        aria-checked={item.kind === k.kind}
        class:on={item.kind === k.kind}
        onclick={() => studio.edit((c) => (c.CustomTemp[index].kind = k.kind))}>{k.label}</button
      >
    {/each}
  </div>

  <div class="inputs">
    {#each item.inputs as input (input)}
      {@const info = describeSource(config, studio.hardware, input)}
      <span class="chip" class:warn={info.problem} title={info.detail}>
        {input}
        <button class="unlink" aria-label="Leave out {input}" onclick={() => toggle({ temp: input }, false)}><Icon name="x" size={12} /></button>
      </span>
    {:else}
      <span class="muted small">No sensors yet.</span>
    {/each}
    <button class="btn small ghost" onclick={() => (choosing = !choosing)}>
      <Icon name={choosing ? 'check' : 'plus'} size={14} />
      {choosing ? 'Done' : 'Choose sensors'}
    </button>
  </div>

  {#if choosing}
    <div class="choose">
      <SensorChecklist {isChecked} ontoggle={toggle} exclude={[item.name]} />
    </div>
  {/if}

  <p class="meta">{users.length ? `Used by ${users.join(', ')}` : 'Not used by any curve yet'}</p>
  {#each issues as issue, i (i)}
    <div class="issue {issue.severity}"><Icon name="warning" size={14} /><span>{issue.message}</span></div>
  {/each}
</article>

<style>
  .card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--muted);
  }
  header :global(.name) {
    color: var(--text);
  }
  .segmented {
    display: flex;
    padding: 2px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
  }
  .segmented button {
    flex: 1;
    height: 26px;
    border: 0;
    border-radius: 5px;
    background: none;
    color: var(--text-2);
    cursor: pointer;
  }
  .segmented button.on {
    background: var(--accent);
    color: #fff;
  }
  .inputs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .chip {
    height: 26px;
    padding-right: 4px;
    color: var(--text);
  }
  .chip.warn {
    color: var(--warn);
  }
  .unlink {
    display: inline-flex;
    padding: 2px;
    border: 0;
    border-radius: 50%;
    background: none;
    color: var(--muted);
    cursor: pointer;
  }
  .unlink:hover {
    color: var(--text);
    background: var(--surface-2);
  }
  .choose {
    display: flex;
    max-height: 320px;
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
  }
  .choose :global(.checklist) {
    flex: 1;
  }
  .meta {
    margin: 0;
    font-size: 12.5px;
    color: var(--muted);
  }
  .small {
    font-size: 12.5px;
  }
</style>
