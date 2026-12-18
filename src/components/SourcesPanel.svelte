<script lang="ts">
  // The temperatures curves can follow: sensors (fan-control's Temps) and
  // combinations of them (its CustomTemps).

  import { describeHardware, groupByDevice, isUsefulTemperature, shortName } from '../lib/hardware'
  import { emptyConfig, removeNode, tempForSensor, uniqueName, usersOf } from '../lib/model'
  import { studio } from '../lib/studio.svelte'
  import type { CustomTempKind } from '../lib/types'
  import { issuesFor } from '../lib/validate'
  import Icon from './Icon.svelte'
  import Menu, { type MenuEntry } from './Menu.svelte'
  import NameField from './NameField.svelte'
  import SourcePicker from './SourcePicker.svelte'

  const config = $derived(studio.config ?? emptyConfig())
  const sensors = $derived((studio.hardware?.Temp ?? []).filter(isUsefulTemperature))
  const usedIds = $derived(new Set(config.Temp.map((t) => t.id)))

  const addMenu: MenuEntry[] = $derived([
    {
      label: 'Combined temperature',
      icon: 'combine',
      hint: 'hottest, average…',
      onclick: () =>
        studio.edit((c) => {
          c.CustomTemp.push({ name: uniqueName(c, 'Hottest'), kind: 'Max', inputs: [] })
        }),
    },
    ...groupByDevice(sensors.filter((s) => !usedIds.has(s.id))).flatMap((group) => [
      { heading: group.label } as MenuEntry,
      ...group.items.map((s) => ({
        label: shortName(s),
        icon: 'thermometer' as const,
        onclick: () => studio.edit((c) => void tempForSensor(c, s)),
      })),
    ]),
  ])

  const KINDS: { kind: CustomTempKind; label: string }[] = [
    { kind: 'Max', label: 'Hottest' },
    { kind: 'Average', label: 'Average' },
    { kind: 'Min', label: 'Coolest' },
  ]

  function usedBy(name: string): string {
    const users = usersOf(config, name).map((r) => config[r.kind][r.index].name)
    return users.length ? `Used by ${users.join(', ')}` : 'Not used'
  }

  function remove(kind: 'Temp' | 'CustomTemp', index: number) {
    const name = config[kind][index].name
    studio.edit((c) => removeNode(c, { kind, index }))
    studio.toast('info', `Removed "${name}".`, { label: 'Undo', run: () => studio.undo() })
  }
</script>

<section class="panel">
  <div class="head">
    <h2 class="panel-title">Temperatures <span class="count">{config.Temp.length + config.CustomTemp.length}</span></h2>
    <Menu label="Add a temperature" icon="plus" small items={addMenu} />
  </div>

  {#if config.Temp.length + config.CustomTemp.length === 0}
    <p class="empty muted">Curves pick their temperature themselves; it appears here once one does.</p>
  {/if}

  <ul>
    {#each config.Temp as temp, index (index)}
      {@const issues = issuesFor(studio.issues, 'Temp', index)}
      <li class="item">
        <div class="top">
          <Icon name="thermometer" size={15} />
          <NameField value={temp.name} nodeRef={{ kind: 'Temp', index }} label="Temperature name" />
          <Menu label="Temperature actions" small items={[{ label: 'Remove', icon: 'trash', danger: true, onclick: () => remove('Temp', index) }]} />
        </div>
        <select
          class="field"
          value={temp.id ?? ''}
          aria-label="Sensor"
          onchange={(e) => {
            const id = e.currentTarget.value
            studio.edit((c) => {
              if (id) c.Temp[index].id = id
              else delete c.Temp[index].id
            })
          }}
        >
          {#if !temp.id}<option value="">No sensor</option>{/if}
          {#if temp.id && !sensors.some((s) => s.id === temp.id)}
            <option value={temp.id}>{studio.hardware ? `Not on this computer (${temp.id})` : temp.id}</option>
          {/if}
          {#each groupByDevice(sensors) as group (group.label)}
            <optgroup label={group.label}>
              {#each group.items as s (s.id)}
                <option value={s.id}>{shortName(s)}</option>
              {/each}
            </optgroup>
          {/each}
        </select>
        <p class="meta muted">{usedBy(temp.name)}</p>
        {#each issues as issue, i (i)}
          <div class="issue {issue.severity}"><Icon name="warning" size={14} /><span>{issue.message}</span></div>
        {/each}
      </li>
    {/each}

    {#each config.CustomTemp as custom, index (index)}
      {@const issues = issuesFor(studio.issues, 'CustomTemp', index)}
      <li class="item">
        <div class="top">
          <Icon name="combine" size={15} />
          <NameField value={custom.name} nodeRef={{ kind: 'CustomTemp', index }} label="Combined temperature name" />
          <Menu
            label="Combined temperature actions"
            small
            items={[{ label: 'Remove', icon: 'trash', danger: true, onclick: () => remove('CustomTemp', index) }]}
          />
        </div>
        <div class="segmented" role="radiogroup" aria-label="How to combine">
          {#each KINDS as k (k.kind)}
            <button
              role="radio"
              aria-checked={custom.kind === k.kind}
              class:on={custom.kind === k.kind}
              onclick={() => studio.edit((c) => (c.CustomTemp[index].kind = k.kind))}>{k.label}</button
            >
          {/each}
        </div>
        <div class="inputs">
          {#each custom.inputs as input, i (i)}
            {@const t = config.Temp.find((x) => x.name === input)}
            {@const s = sensors.find((x) => x.id === t?.id)}
            <span class="chip" title={s ? describeHardware(s) : input}>
              {input}
              <button
                class="unlink"
                aria-label="Leave out {input}"
                onclick={() => studio.edit((c) => c.CustomTemp[index].inputs.splice(i, 1))}><Icon name="x" size={12} /></button
              >
            </span>
          {/each}
        </div>
        <SourcePicker
          value={undefined}
          combined={false}
          exclude={custom.inputs}
          placeholder="Add a temperature"
          label="Add a temperature to combine"
          assign={(c, name) => {
            if (name) c.CustomTemp[index].inputs.push(name)
          }}
        />
        <p class="meta muted">{usedBy(custom.name)}</p>
        {#each issues as issue, i (i)}
          <div class="issue {issue.severity}"><Icon name="warning" size={14} /><span>{issue.message}</span></div>
        {/each}
      </li>
    {/each}
  </ul>
</section>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  ul {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .item {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
  }
  .top {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--muted);
  }
  .top :global(.name) {
    color: var(--text);
  }
  select {
    height: 28px;
    font-size: 13px;
    color: var(--text-2);
  }
  .meta {
    margin: 0;
    font-size: 12px;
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
    height: 24px;
    border: 0;
    border-radius: 5px;
    background: none;
    color: var(--text-2);
    font-size: 12.5px;
    cursor: pointer;
  }
  .segmented button.on {
    background: var(--accent);
    color: #fff;
  }
  .inputs {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .inputs:empty {
    display: none;
  }
  .inputs .chip {
    padding-right: 4px;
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
  }
  .empty {
    margin: 0;
    font-size: 13px;
  }
</style>
