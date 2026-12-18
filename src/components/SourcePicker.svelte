<script lang="ts">
  // Picks a temperature: one already in the configuration, or a sensor from
  // fan-control's hardware list, which is then added to the configuration.

  import { deviceOf, groupByDevice, isUsefulTemperature, shortName } from '../lib/hardware'
  import { emptyConfig, tempForSensor } from '../lib/model'
  import { studio } from '../lib/studio.svelte'
  import type { Config } from '../lib/types'

  let {
    value,
    assign,
    combined = true,
    exclude = [],
    placeholder = 'Choose a temperature',
    label,
  }: {
    value: string | undefined
    /** Sets the pick, inside the same step of history as adding a sensor. */
    assign: (config: Config, name: string | undefined) => void
    /** Whether combined temperatures (CustomTemp) may be picked. */
    combined?: boolean
    exclude?: string[]
    placeholder?: string
    label: string
  } = $props()

  const config = $derived(studio.config ?? emptyConfig())
  const temps = $derived(config.Temp.filter((t) => !exclude.includes(t.name)))
  const customs = $derived(combined ? config.CustomTemp.filter((t) => !exclude.includes(t.name)) : [])
  const usedIds = $derived(new Set(config.Temp.map((t) => t.id)))
  const sensorGroups = $derived(
    groupByDevice((studio.hardware?.Temp ?? []).filter((s) => isUsefulTemperature(s) && !usedIds.has(s.id))),
  )
  const missing = $derived(value !== undefined && !config.Temp.some((t) => t.name === value) && !config.CustomTemp.some((t) => t.name === value))

  function describeTemp(name: string): string {
    const temp = config.Temp.find((t) => t.name === name)
    const sensor = studio.hardware?.Temp.find((s) => s.id === temp?.id)
    return sensor && shortName(sensor) !== name ? `${name} · ${shortName(sensor)}, ${deviceOf(sensor)}` : name
  }

  const KIND_WORD = { Max: 'hottest of', Min: 'coolest of', Average: 'average of' } as const

  function pick(e: Event) {
    const v = (e.currentTarget as HTMLSelectElement).value
    studio.edit((c) => {
      if (v.startsWith('hw:')) {
        const sensor = studio.hardware?.Temp.find((s) => s.id === v.slice(3))
        if (sensor) assign(c, tempForSensor(c, sensor))
      } else {
        assign(c, v || undefined)
      }
    })
  }
</script>

<select class="field picker" aria-label={label} title={label} value={value ?? ''} onchange={pick}>
  <option value="">{placeholder}</option>
  {#if missing}
    <option value={value}>{value} (not in this configuration)</option>
  {/if}
  {#if temps.length || customs.length}
    <optgroup label="In this configuration">
      {#each temps as t (t.name)}
        <option value={t.name}>{describeTemp(t.name)}</option>
      {/each}
      {#each customs as t (t.name)}
        <option value={t.name}>{t.name}  ({KIND_WORD[t.kind]} {t.inputs.length})</option>
      {/each}
    </optgroup>
  {/if}
  {#each sensorGroups as group (group.label)}
    <optgroup label="Add from {group.label}">
      {#each group.items as s (s.id)}
        <option value="hw:{s.id}">{shortName(s)}</option>
      {/each}
    </optgroup>
  {/each}
</select>

<style>
  .picker {
    flex: 1;
    min-width: 0;
  }
</style>
