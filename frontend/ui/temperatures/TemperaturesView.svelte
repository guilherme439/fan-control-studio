<script lang="ts">
  // Every temperature: the sensors fan-control lists, the ones this
  // configuration uses and what it calls them, and its combined
  // temperatures.

  import { issuesFor } from '../../fan-control/issues'
  import { emptyConfig, type HardwarePart, type ItemRef, type SensorTemperature } from '../../studio/config'
  import { groupByDevice } from '../../studio/hardware'
  import { remove as removeItem, uniqueName } from '../../studio/names'
  import { studio } from '../../studio/studio.svelte'
  import { matches, temperatureForSensor, temperatureUsers } from '../../studio/temperatures'
  import { toasts } from '../../studio/toasts.svelte'
  import Icon from '../controls/Icon.svelte'
  import NameField from '../controls/NameField.svelte'
  import { navigation, revealAs } from '../navigation.svelte'
  import CombinedCard from './CombinedCard.svelte'

  let query = $state('')
  let showConstant = $state(false)
  let closed = $state(new Set<string>())

  const config = $derived(studio.config ?? emptyConfig())
  const hardware = $derived(studio.hardware)
  const sensors = $derived(hardware?.temperatureSensors ?? [])
  /** The sensor temperatures, each with its place in the configuration. */
  const sensorTemperatures = $derived(
    config.temperatures.flatMap((temperature, index) => (temperature.type === 'sensor' ? [{ temperature, index }] : [])),
  )
  const combinedTemperatures = $derived(
    config.temperatures.flatMap((temperature, index) => (temperature.type === 'combined' ? [{ temperature, index }] : [])),
  )
  const isUsed = (sensor: HardwarePart) => sensorTemperatures.some(({ temperature }) => temperature.sensor === sensor.id)
  /** Constant readings, left out of the list unless asked for. Ones in use always show. */
  const hiddenCount = $derived(sensors.filter((sensor) => sensor.constant && !isUsed(sensor)).length)
  const groups = $derived(
    groupByDevice(
      sensors.filter((sensor) => {
        const shown = showConstant || !sensor.constant || isUsed(sensor)
        const names = readersOf(sensor).map(({ temperature }) => temperature.name)
        return shown && matches(query, sensor.shortName, sensor.device, ...names)
      }),
    ),
  )
  /** Temperatures whose sensor this computer does not have, or that have none. */
  const unlinked = $derived(
    hardware
      ? sensorTemperatures.filter(({ temperature }) => !temperature.sensor || !sensors.some((sensor) => sensor.id === temperature.sensor))
      : [],
  )
  const withoutHardwareList = $derived(hardware ? [] : sensorTemperatures)

  /** The configuration's temperatures that read `sensor`. */
  function readersOf(sensor: HardwarePart): { temperature: SensorTemperature; index: number }[] {
    return sensorTemperatures.filter(({ temperature }) => temperature.sensor === sensor.id)
  }

  function refOf(index: number): ItemRef {
    return { list: 'temperatures', index }
  }

  /** Which curves follow it, briefly; nothing when none do. */
  function usedBy(name: string): { short: string; long: string } | null {
    const users = temperatureUsers(config, name)
    if (users.length === 0) return null
    return { short: users.length === 1 ? users[0] : `${users.length} curves`, long: `Used by ${users.join(', ')}` }
  }

  function add(sensor: HardwarePart) {
    let name = ''
    studio.edit((edited) => (name = temperatureForSensor(edited, sensor)))
    navigation.reveal('temperature', name)
  }

  function remove(index: number) {
    const name = config.temperatures[index].name
    studio.edit((edited) => removeItem(edited, refOf(index)))
    toasts.show('info', `Removed "${name}".`, { label: 'Undo', run: () => studio.undo() })
  }

  function relink(index: number, id: string) {
    studio.edit((edited) => {
      const temperature = edited.temperatures[index] as SensorTemperature
      if (id) temperature.sensor = id
      else delete temperature.sensor
    })
  }

  function addCombined() {
    let name = ''
    studio.edit((edited) => {
      // A plain name: what it combines is chosen next, and it can be renamed
      // once it is clear what it is.
      name = uniqueName(edited, 'New combined temperature')
      edited.temperatures.push({ type: 'combined', name, combine: 'hottest', of: [] })
    })
    navigation.reveal('temperature', name)
  }

  function toggleGroup(group: string) {
    const next = new Set(closed)
    if (next.has(group)) next.delete(group)
    else next.add(group)
    closed = next
  }
</script>

<div class="page">
  <section class="sensors">
    <div class="head">
      <h2 class="panel-title">Sensors <span class="count">{sensors.length}</span></h2>
      <label class="search">
        <Icon name="search" size={14} />
        <input placeholder="Search sensors" bind:value={query} spellcheck="false" />
      </label>
    </div>
    <p class="intro">
      Every temperature sensor fan-control lists. Add the ones your curves should follow, and rename them to something you will recognize.
    </p>

    {#if unlinked.length}
      <div class="group-box attention">
        <div class="group-title"><Icon name="warning" size={15} /> Not on this computer</div>
        <p class="hint">These come from another computer or system, or lost their sensor. Choose the sensor they stand for here.</p>
        {#each unlinked as { temperature, index } (index)}
          {@const issues = issuesFor(studio.issues, refOf(index))}
          {@const used = usedBy(temperature.name)}
          <div class="row linked" {@attach revealAs('temperature', temperature.name)}>
            <NameField value={temperature.name} item={refOf(index)} label="Temperature name" />
            {#if used}<span class="used" title={used.long}><Icon name="curve" size={12} />{used.short}</span>{/if}
            <select class="field relink" value="" aria-label="Sensor for {temperature.name}" onchange={(e) => relink(index, e.currentTarget.value)}>
              <option value="" disabled>{temperature.sensor ? 'Choose its sensor here' : 'Choose a sensor'}</option>
              {#each groupByDevice(sensors.filter((sensor) => !sensor.constant)) as group (group.label)}
                <optgroup label={group.label}>
                  {#each group.parts as sensor (sensor.id)}<option value={sensor.id}>{sensor.shortName}</option>{/each}
                </optgroup>
              {/each}
            </select>
            <button class="btn icon small ghost remove" aria-label="Remove {temperature.name}" title="Remove" onclick={() => remove(index)}><Icon name="trash" size={15} /></button>
            {#each issues as issue, place (place)}
              <div class="issue {issue.severity} full"><Icon name="warning" size={14} /><span>{issue.message}</span></div>
            {/each}
          </div>
        {/each}
      </div>
    {/if}

    {#each withoutHardwareList as { temperature, index } (index)}
      {@const used = usedBy(temperature.name)}
      <div class="row linked bare" {@attach revealAs('temperature', temperature.name)}>
        <NameField value={temperature.name} item={refOf(index)} label="Temperature name" />
        <span class="meta" title={temperature.sensor}>{temperature.sensor ?? 'No sensor'}</span>
        {#if used}<span class="used" title={used.long}><Icon name="curve" size={12} />{used.short}</span>{/if}
        <button class="btn icon small ghost remove" aria-label="Remove {temperature.name}" title="Remove" onclick={() => remove(index)}><Icon name="trash" size={15} /></button>
      </div>
    {/each}

    {#each groups as group (group.label)}
      {@const open = query.trim() !== '' || !closed.has(group.label)}
      <div class="group-box">
        <button class="group-title toggle" aria-expanded={open} onclick={() => toggleGroup(group.label)}>
          <span class="chev" class:open><Icon name="chevron" size={15} /></span>
          {group.label}
          <span class="count">{group.parts.length}</span>
        </button>
        {#if open}
          {#each group.parts as sensor (sensor.id)}
            {@const readers = readersOf(sensor)}
            {#if readers.length}
              {#each readers as { temperature, index } (index)}
                {@const used = usedBy(temperature.name)}
                <div class="row linked" {@attach revealAs('temperature', temperature.name)}>
                  <NameField value={temperature.name} item={refOf(index)} label="Name for {sensor.shortName}" />
                  {#if sensor.shortName !== temperature.name}<span class="meta" title="The sensor's own name">{sensor.shortName}</span>{/if}
                  {#if used}<span class="used" title={used.long}><Icon name="curve" size={12} />{used.short}</span>{/if}
                  <button
                    class="btn icon small ghost remove"
                    aria-label="Remove {temperature.name}"
                    title="Remove from this configuration"
                    onclick={() => remove(index)}><Icon name="trash" size={15} /></button
                  >
                </div>
              {/each}
            {:else}
              <div class="row">
                <span class="sensor-name" title={sensor.id}>{sensor.shortName}</span>
                <button class="btn small ghost add" onclick={() => add(sensor)}><Icon name="plus" size={14} /> Add</button>
              </div>
            {/if}
          {/each}
        {/if}
      </div>
    {:else}
      {#if !hardware}
        <p class="intro">fan-control has not listed your sensors yet. Use <strong>Read hardware</strong> above.</p>
      {:else if query}
        <p class="intro">No sensor matches “{query}”.</p>
      {/if}
    {/each}

    {#if hiddenCount > 0}
      <button class="btn small ghost more" onclick={() => (showConstant = !showConstant)}>
        {showConstant ? 'Hide' : 'Show'}
        {hiddenCount} sensors that never change (a memory module's limits)
      </button>
    {/if}
  </section>

  <section class="combined">
    <div class="head">
      <h2 class="panel-title">Combined temperatures <span class="count">{combinedTemperatures.length}</span></h2>
      <button class="btn small" onclick={addCombined}><Icon name="plus" size={14} /> New</button>
    </div>
    <p class="intro">The hottest, average or coolest of several sensors, for a curve that should follow more than one, such as case fans following whichever of the CPU and GPU is hotter.</p>
    {#each combinedTemperatures as { temperature, index } (index)}
      <CombinedCard item={temperature} {index} />
    {:else}
      <div class="empty">
        <Icon name="combine" size={30} stroke={1.5} />
        <p>No combined temperatures yet.</p>
        <button class="btn primary small" onclick={addCombined}><Icon name="plus" size={14} /> New combined temperature</button>
      </div>
    {/each}
  </section>
</div>

<style>
  .page {
    display: grid;
    grid-template-columns: minmax(420px, 1.2fr) minmax(380px, 1fr);
    gap: 18px;
    height: 100%;
    min-height: 0;
  }
  section {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
    overflow-y: auto;
    scrollbar-gutter: stable;
    padding: 0 4px 24px 0;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 32px;
  }
  .intro {
    margin: 0;
    font-size: 13px;
    color: var(--muted);
  }
  .search {
    display: flex;
    align-items: center;
    gap: 7px;
    width: 240px;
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
  .group-box {
    display: flex;
    flex-direction: column;
    padding: 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }
  .group-box.attention {
    border-color: color-mix(in srgb, var(--warn) 45%, var(--border));
  }
  .group-title {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 6px 8px;
    font-weight: 650;
    color: var(--text-2);
  }
  .attention .group-title {
    color: var(--warn);
  }
  .group-title.toggle {
    width: 100%;
    border: 0;
    border-radius: 7px;
    background: none;
    cursor: pointer;
  }
  .group-title.toggle:hover {
    background: var(--surface-2);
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
    font-size: 12px;
    color: var(--muted);
  }
  .hint {
    margin: 0 8px 6px;
    font-size: 12.5px;
    color: var(--muted);
  }
  .row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    min-height: 34px;
    padding: 1px 6px 1px 30px;
    border-radius: 7px;
  }
  .attention .row,
  .row.bare {
    padding-left: 12px;
  }
  .row:hover {
    background: var(--surface-2);
  }
  .row.linked :global(.name) {
    flex: 1 1 120px;
  }
  .meta {
    max-width: 40%;
    font-size: 12px;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .used {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 40%;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--accent-strong);
    font-size: 11.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .remove {
    opacity: 0;
  }
  .row:hover .remove,
  .remove:focus-visible {
    opacity: 1;
  }
  .sensor-name {
    flex: 1;
    color: var(--text-2);
  }
  .add {
    opacity: 0.55;
  }
  .row:hover .add,
  .add:focus-visible {
    opacity: 1;
  }
  .relink {
    width: 200px;
    height: 28px;
    font-size: 13px;
  }
  .full {
    flex-basis: 100%;
  }
  .more {
    align-self: flex-start;
    color: var(--muted);
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 32px 16px;
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius);
    color: var(--muted);
    text-align: center;
  }
  .empty p {
    margin: 4px 0 8px;
  }
</style>
