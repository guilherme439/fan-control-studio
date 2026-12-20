<script lang="ts">
  // One combined temperature: how it combines, and which sensors.

  import { untrack } from 'svelte'
  import { issuesFor } from '../../fan-control/issues'
  import { emptyConfig, type CombinedTemperature, type StudioConfig } from '../../studio/config'
  import { remove as removeItem } from '../../studio/names'
  import { studio } from '../../studio/studio.svelte'
  import { COMBINES, describeTemperature, temperatureUsers, useChoice, type SensorChoice } from '../../studio/temperatures'
  import { toasts } from '../../studio/toasts.svelte'
  import Icon from '../controls/Icon.svelte'
  import NameField from '../controls/NameField.svelte'
  import { revealAs } from '../navigation.svelte'
  import SensorChecklist from './SensorChecklist.svelte'

  let { item, index }: { item: CombinedTemperature; index: number } = $props()

  // A new one opens with its sensor list showing.
  let choosing = $state(untrack(() => item.of.length === 0))

  const ref = $derived({ list: 'temperatures' as const, index })
  const config = $derived(studio.config ?? emptyConfig())
  const users = $derived(temperatureUsers(config, item.name))
  const issues = $derived(issuesFor(studio.issues, ref))

  const isChecked = (choice: SensorChoice) => 'temperature' in choice && item.of.includes(choice.temperature)

  /** The combined temperature in the configuration being edited. */
  function edited(config: StudioConfig): CombinedTemperature {
    return config.temperatures[index] as CombinedTemperature
  }

  function toggle(choice: SensorChoice, on: boolean) {
    studio.edit((config) => {
      const combined = edited(config)
      if (on) {
        const name = useChoice(config, choice)
        if (!combined.of.includes(name)) combined.of.push(name)
      } else if ('temperature' in choice) {
        combined.of = combined.of.filter((name) => name !== choice.temperature)
      }
    })
  }

  function remove() {
    const name = item.name
    studio.edit((config) => removeItem(config, ref))
    toasts.show('info', `Removed "${name}".`, { label: 'Undo', run: () => studio.undo() })
  }
</script>

<article class="card" {@attach revealAs('temperature', item.name)}>
  <header>
    <Icon name="combine" size={16} />
    <NameField value={item.name} item={ref} label="Combined temperature name" strong />
    <button class="btn icon small ghost" aria-label="Remove {item.name}" title="Remove" onclick={remove}><Icon name="trash" size={15} /></button>
  </header>

  <div class="segmented" role="radiogroup" aria-label="How to combine">
    {#each COMBINES as { combine, label } (combine)}
      <button
        role="radio"
        aria-checked={item.combine === combine}
        class:on={item.combine === combine}
        onclick={() => studio.edit((config) => (edited(config).combine = combine))}>{label}</button
      >
    {/each}
  </div>

  <div class="inputs">
    {#each item.of as name (name)}
      {@const info = describeTemperature(config, studio.hardware, name)}
      <span class="chip" class:warn={info.problem} title={info.detail}>
        {name}
        <button class="unlink" aria-label="Leave out {name}" onclick={() => toggle({ temperature: name }, false)}><Icon name="x" size={12} /></button>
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
  {#each issues as issue, place (place)}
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
