<script lang="ts">
  // Choosing the temperature a curve follows, and quick changes to
  // temperatures on the way: renaming one, combining a few. Everything else
  // about temperatures is on the Temperatures & Sensors tab.

  import { emptyConfig, findByName, isNameTaken, renameNode } from '../lib/model'
  import { studio } from '../lib/studio.svelte'
  import {
    COMBINE_KINDS,
    choiceKey,
    choiceName,
    createCombined,
    describeSource,
    matches,
    sensorChoices,
    suggestCombinedName,
    temperatureUsers,
    useChoice,
    type SensorChoice,
    type SensorEntry,
  } from '../lib/temperatures'
  import type { Config, CustomTempKind } from '../lib/types'
  import Icon from './Icon.svelte'
  import Popover from './Popover.svelte'
  import SensorChecklist from './SensorChecklist.svelte'

  let {
    value,
    assign,
    label,
  }: {
    value: string | undefined
    /** Sets the choice, in the same step of history as anything it adds. */
    assign: (config: Config, name: string | undefined) => void
    label: string
  } = $props()

  let anchor = $state<HTMLButtonElement>()
  let open = $state(false)
  let mode = $state<'pick' | 'combine' | 'edit-temp' | 'edit-combined'>('pick')
  let query = $state('')
  let opened = $state(new Set<string>())

  // What the combine and edit forms work on.
  let editing = $state<string | null>(null)
  let draftName = $state('')
  let draftKind = $state<CustomTempKind>('Max')
  let draftChoices = $state<SensorChoice[]>([])

  const config = $derived(studio.config ?? emptyConfig())
  const current = $derived(value ? describeSource(config, studio.hardware, value) : null)
  const searching = $derived(query.trim() !== '')
  /** Combined temperatures: few, and made by hand, so always listed. */
  const combined = $derived(
    config.CustomTemp.map((t) => describeSource(config, studio.hardware, t.name)).filter((s) => matches(query, s.name, s.detail)),
  )
  /** Single sensors something already follows, for a quick pick. While
   * searching, the sensor groups below show them anyway. */
  const inUse = $derived(
    searching
      ? []
      : config.Temp.filter((t) => t.name === value || temperatureUsers(config, t.name).length > 0).map((t) =>
          describeSource(config, studio.hardware, t.name),
        ),
  )
  const groups = $derived(sensorChoices(config, studio.hardware, query, (name) => name === value))
  const suggestion = $derived(suggestCombinedName(draftKind, draftChoices.map(choiceName)))
  const nameProblem = $derived.by(() => {
    const name = draftName.trim()
    if (!name || name === editing) return null
    return isNameTaken(config, name) ? 'Something in this configuration already has that name.' : null
  })

  function show() {
    mode = 'pick'
    query = ''
    open = !open
  }

  function pick(name: string) {
    studio.edit((c) => assign(c, name))
    open = false
  }

  function pickEntry(entry: SensorEntry) {
    studio.edit((c) => assign(c, useChoice(c, entry.choice)))
    open = false
  }

  function isOpen(label: string): boolean {
    return searching || groups.length === 1 || opened.has(label) || label === 'Not on this computer' || label === 'In this configuration'
  }

  function toggleGroup(label: string) {
    const next = new Set(opened)
    if (next.has(label)) next.delete(label)
    else next.add(label)
    opened = next
  }

  function startCombine() {
    editing = null
    draftName = ''
    draftKind = 'Max'
    // Start from what the curve follows now, if it is a single sensor.
    draftChoices = current?.type === 'Temp' && value ? [{ temp: value }] : []
    mode = 'combine'
  }

  function startEdit(name: string) {
    editing = name
    draftName = name
    const custom = config.CustomTemp.find((t) => t.name === name)
    if (custom) {
      draftKind = custom.kind
      draftChoices = custom.inputs.map((temp) => ({ temp }))
      mode = 'edit-combined'
    } else {
      mode = 'edit-temp'
    }
  }

  const isChecked = (choice: SensorChoice) => draftChoices.some((c) => choiceKey(c) === choiceKey(choice))
  function toggle(choice: SensorChoice, on: boolean) {
    draftChoices = on ? [...draftChoices, choice] : draftChoices.filter((c) => choiceKey(c) !== choiceKey(choice))
  }

  function createAndUse() {
    if (nameProblem || draftChoices.length === 0) return
    studio.edit((c) => assign(c, createCombined(c, draftKind, draftChoices, draftName)))
    open = false
  }

  function saveEdit() {
    if (nameProblem || !editing) return
    const from = editing
    const to = draftName.trim() || from
    studio.edit((c) => {
      if (mode === 'edit-combined') {
        const custom = c.CustomTemp.find((t) => t.name === from)
        if (custom) {
          custom.kind = draftKind
          custom.inputs = draftChoices.map((choice) => useChoice(c, choice))
        }
      }
      const ref = findByName(c, from)
      if (ref && to !== from) renameNode(c, ref, to)
    })
    mode = 'pick'
  }

  function manage() {
    open = false
    studio.view = 'temperatures'
  }
</script>

<button bind:this={anchor} class="trigger field" class:problem={current?.problem} aria-label={label} title={label} onclick={show}>
  <Icon name={current?.type === 'CustomTemp' ? 'combine' : 'thermometer'} size={15} />
  {#if current}
    <span class="name">{current.name}</span>
    <span class="detail">{current.detail}</span>
  {:else}
    <span class="placeholder">Choose a temperature</span>
  {/if}
  <span class="chev"><Icon name="chevron" size={15} /></span>
</button>

<Popover {anchor} bind:open width={420} label="Choose a temperature">
  {#if mode === 'pick'}
    <div class="head">
      <label class="search">
        <Icon name="search" size={14} />
        <!-- svelte-ignore a11y_autofocus -->
        <input placeholder="Search temperatures and sensors" bind:value={query} spellcheck="false" autofocus />
      </label>
    </div>
    <div class="body">
      {#snippet source(s: { name: string; type: string; detail: string; problem: boolean })}
        <div class="item" class:selected={s.name === value}>
          <button class="choose" onclick={() => pick(s.name)}>
            <Icon name={s.type === 'CustomTemp' ? 'combine' : 'thermometer'} size={15} />
            <span class="text">
              <span class="name">{s.name}</span>
              <span class="detail" class:warn={s.problem}>{s.detail}</span>
            </span>
            {#if s.name === value}<Icon name="check" size={15} />{/if}
          </button>
          <button class="edit" aria-label="Edit {s.name}" title="Edit" onclick={() => startEdit(s.name)}><Icon name="edit" size={14} /></button>
        </div>
      {/snippet}

      {#if combined.length}
        <div class="section">Combined</div>
        {#each combined as s (s.name)}{@render source(s)}{/each}
      {/if}
      {#if inUse.length}
        <div class="section">In use</div>
        {#each inUse as s (s.name)}{@render source(s)}{/each}
      {/if}

      {#if groups.length}
        <div class="section">Sensors</div>
        {#each groups as group (group.label)}
          {@const isOpenNow = isOpen(group.label)}
          <button class="group" aria-expanded={isOpenNow} onclick={() => toggleGroup(group.label)}>
            <span class="gchev" class:open={isOpenNow}><Icon name="chevron" size={14} /></span>
            <span>{group.label}</span>
            <span class="count">{group.entries.length}</span>
          </button>
          {#if isOpenNow}
            {#each group.entries as entry (choiceKey(entry.choice))}
              {@const chosen = 'temp' in entry.choice && entry.name === value}
              <div class="item" class:selected={chosen}>
                <button class="choose sensor" onclick={() => pickEntry(entry)}>
                  <span class="name">{entry.name}</span>
                  {#if entry.sensorName}<span class="sub">{entry.sensorName}</span>{/if}
                  {#if chosen}<span class="tick"><Icon name="check" size={15} /></span>{/if}
                </button>
                {#if 'temp' in entry.choice}
                  <button class="edit" aria-label="Edit {entry.name}" title="Edit" onclick={() => startEdit(entry.name)}><Icon name="edit" size={14} /></button>
                {/if}
              </div>
            {/each}
          {/if}
        {/each}
      {:else if !studio.hardware && !searching}
        <p class="note">Read the hardware list from fan-control to see your sensors.</p>
      {/if}

      {#if searching && combined.length === 0 && groups.length === 0}
        <p class="note">Nothing matches “{query}”.</p>
      {/if}
    </div>
    <div class="foot">
      <button class="link" onclick={startCombine}><Icon name="combine" size={14} /> Combine sensors</button>
      <span class="grow"></span>
      <button class="link" onclick={manage}><Icon name="thermometer" size={14} /> All temperatures</button>
    </div>
  {:else}
    <div class="head titled">
      <button class="btn icon small ghost" aria-label="Back" onclick={() => (mode = 'pick')}><Icon name="back" /></button>
      <span class="title">
        {mode === 'combine' ? 'Combine sensors' : `Edit “${editing}”`}
      </span>
    </div>
    <div class="body form">
      <label class="field-row">
        <span class="label">Name</span>
        <input class="field" bind:value={draftName} placeholder={mode === 'combine' ? suggestion : ''} spellcheck="false" />
      </label>
      {#if nameProblem}<p class="error">{nameProblem}</p>{/if}

      {#if mode === 'edit-temp' && editing}
        <p class="note">{describeSource(config, studio.hardware, editing).detail}</p>
        <p class="note">To change which sensor it reads, use <button class="inline-link" onclick={manage}>the Temperatures &amp; Sensors tab</button>.</p>
      {:else}
        <div class="segmented" role="radiogroup" aria-label="How to combine">
          {#each COMBINE_KINDS as k (k.kind)}
            <button role="radio" aria-checked={draftKind === k.kind} class:on={draftKind === k.kind} onclick={() => (draftKind = k.kind)}>{k.label}</button>
          {/each}
        </div>
        <SensorChecklist {isChecked} ontoggle={toggle} exclude={editing ? [editing] : []} />
      {/if}
    </div>
    <div class="foot">
      {#if mode !== 'edit-temp'}
        <span class="muted small">{draftChoices.length} chosen</span>
      {/if}
      <span class="grow"></span>
      <button class="btn small" onclick={() => (mode = 'pick')}>Cancel</button>
      {#if mode === 'combine'}
        <button class="btn small primary" disabled={draftChoices.length === 0 || !!nameProblem} onclick={createAndUse}>Create and use</button>
      {:else}
        <button class="btn small primary" disabled={!!nameProblem} onclick={saveEdit}>Save</button>
      {/if}
    </div>
  {/if}
</Popover>

<style>
  .trigger {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    min-width: 0;
    height: 32px;
    text-align: left;
    color: var(--muted);
    cursor: pointer;
  }
  .trigger.problem {
    border-color: color-mix(in srgb, var(--warn) 60%, var(--border-strong));
  }
  .trigger .name {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--text);
    font-weight: 550;
    white-space: nowrap;
  }
  .trigger .detail {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12.5px;
  }
  .trigger .placeholder {
    flex: 1;
    color: var(--text-2);
  }
  .chev {
    display: inline-flex;
    margin-left: auto;
  }

  .head {
    padding: 10px 10px 6px;
  }
  .head.titled {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--border);
  }
  .title {
    font-weight: 650;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 7px;
    height: 32px;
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
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 6px 6px;
  }
  .body.form {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px;
    min-height: min(380px, 60vh);
  }
  .section {
    padding: 10px 8px 4px;
    font-size: 11px;
    font-weight: 650;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .item {
    display: flex;
    align-items: center;
    border-radius: 7px;
  }
  .item:hover,
  .item.selected {
    background: var(--surface-3);
  }
  .choose {
    display: flex;
    align-items: center;
    gap: 9px;
    flex: 1;
    min-width: 0;
    padding: 6px 8px;
    border: 0;
    border-radius: 7px;
    background: none;
    text-align: left;
    color: var(--text-2);
    cursor: pointer;
  }
  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }
  .text .name {
    color: var(--text);
    font-weight: 550;
  }
  .text .detail {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--muted);
  }
  .detail.warn {
    color: var(--warn);
  }
  .edit {
    display: inline-flex;
    padding: 6px;
    margin-right: 4px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--muted);
    cursor: pointer;
    opacity: 0;
  }
  .item:hover .edit,
  .edit:focus-visible {
    opacity: 1;
  }
  .edit:hover {
    color: var(--text);
    background: var(--surface-2);
  }
  .group {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 6px 8px;
    border: 0;
    border-radius: 7px;
    background: none;
    color: var(--text-2);
    font-weight: 550;
    cursor: pointer;
  }
  .group:hover {
    background: var(--surface-3);
  }
  .gchev {
    display: inline-flex;
    transform: rotate(-90deg);
    transition: transform 0.12s;
  }
  .gchev.open {
    transform: none;
  }
  .count {
    margin-left: auto;
    font-size: 12px;
    color: var(--muted);
  }
  .choose.sensor {
    gap: 8px;
    padding-left: 30px;
  }
  .choose.sensor .name {
    color: var(--text);
    white-space: nowrap;
  }
  .sub {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--muted);
  }
  .tick {
    display: inline-flex;
    margin-left: auto;
  }
  .note {
    margin: 6px 8px;
    font-size: 12.5px;
    color: var(--muted);
  }
  .error {
    margin: -4px 0 0;
    font-size: 12.5px;
    color: var(--danger);
  }
  .field-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .field-row .field {
    height: 32px;
  }
  .segmented {
    display: flex;
    padding: 2px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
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
  .foot {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-top: 1px solid var(--border);
  }
  .grow {
    flex: 1;
  }
  .small {
    font-size: 12.5px;
  }
  .link,
  .inline-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent-strong);
    font-size: 12.5px;
    cursor: pointer;
  }
  .link:hover,
  .inline-link:hover {
    text-decoration: underline;
  }
</style>
