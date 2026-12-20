<script lang="ts">
  // Ticking the sensors a combined temperature uses, by device. Device
  // groups stay closed until opened, searched or ticked in, so the list
  // stays short.

  import { emptyConfig } from '../../studio/config'
  import { studio } from '../../studio/studio.svelte'
  import {
    IN_THIS_CONFIGURATION,
    NOT_ON_THIS_COMPUTER,
    choiceKey,
    sensorChoices,
    type SensorChoice,
    type SensorEntry,
  } from '../../studio/temperatures'
  import Icon from '../controls/Icon.svelte'

  let {
    isChecked,
    ontoggle,
    exclude = [],
  }: {
    isChecked: (choice: SensorChoice) => boolean
    ontoggle: (choice: SensorChoice, on: boolean) => void
    /** Temperatures that cannot be picked: a combination's own name. */
    exclude?: string[]
  } = $props()

  let query = $state('')
  let opened = $state(new Set<string>())

  const config = $derived(studio.config ?? emptyConfig())
  const groups = $derived(
    sensorChoices(config, studio.hardware, query, (name) => isChecked({ temperature: name }))
      .map((group) => ({ ...group, entries: group.entries.filter((entry) => !exclude.includes(entry.name)) }))
      .filter((group) => group.entries.length > 0),
  )

  function isOpen(label: string, entries: SensorEntry[]): boolean {
    return (
      groups.length === 1 ||
      label === NOT_ON_THIS_COMPUTER ||
      label === IN_THIS_CONFIGURATION ||
      query.trim() !== '' ||
      opened.has(label) ||
      entries.some((entry) => isChecked(entry.choice))
    )
  }

  function toggleGroup(label: string) {
    const next = new Set(opened)
    if (next.has(label)) next.delete(label)
    else next.add(label)
    opened = next
  }
</script>

<div class="checklist">
  <label class="search">
    <Icon name="search" size={14} />
    <input placeholder="Search sensors" bind:value={query} spellcheck="false" />
  </label>
  <div class="groups">
    {#each groups as group (group.label)}
      {@const open = isOpen(group.label, group.entries)}
      <button class="group" onclick={() => toggleGroup(group.label)} aria-expanded={open}>
        <span class="chev" class:open><Icon name="chevron" size={14} /></span>
        <span>{group.label}</span>
        <span class="count">{group.entries.length}</span>
      </button>
      {#if open}
        {#each group.entries as entry (choiceKey(entry.choice))}
          <label class="row">
            <input type="checkbox" checked={isChecked(entry.choice)} onchange={(e) => ontoggle(entry.choice, e.currentTarget.checked)} />
            <span class="name">{entry.name}</span>
            {#if entry.sensorName}<span class="detail">{entry.sensorName}</span>{/if}
          </label>
        {/each}
      {/if}
    {:else}
      <p class="none">{query ? 'No sensor matches.' : 'No sensors yet. Read the hardware list from fan-control first.'}</p>
    {/each}
  </div>
</div>

<style>
  .checklist {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 7px;
    height: 30px;
    padding: 0 9px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--muted);
  }
  .search:focus-within {
    border-color: var(--accent);
  }
  .search input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: none;
    outline: none;
    color: var(--text);
  }
  .groups {
    overflow-y: auto;
    min-height: 0;
  }
  .group {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 6px 4px;
    border: 0;
    background: none;
    color: var(--text-2);
    font-size: 12px;
    font-weight: 650;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    cursor: pointer;
  }
  .group:hover {
    color: var(--text);
  }
  .chev {
    display: inline-flex;
    transform: rotate(-90deg);
    transition: transform 0.12s;
  }
  .chev.open {
    transform: none;
  }
  .count {
    margin-left: auto;
    font-weight: 500;
    color: var(--muted);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 5px 6px 5px 24px;
    border-radius: 6px;
    cursor: pointer;
  }
  .row:hover {
    background: var(--surface-3);
  }
  .row input {
    accent-color: var(--accent);
    margin: 0;
  }
  .name {
    white-space: nowrap;
  }
  .detail {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--muted);
  }
  .none {
    margin: 8px 4px;
    font-size: 12.5px;
    color: var(--muted);
  }
</style>
