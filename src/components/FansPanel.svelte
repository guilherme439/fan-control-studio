<script lang="ts">
  // The fan outputs (fan-control's Controls): which curve each follows.

  import { curveColor } from '../lib/colors'
  import { deviceOf, groupByDevice, shortName } from '../lib/hardware'
  import { BEHAVIOR_LABELS, addControl, behaviors, emptyConfig, removeNode } from '../lib/model'
  import { studio } from '../lib/studio.svelte'
  import type { Control } from '../lib/types'
  import { issuesFor } from '../lib/validate'
  import Icon from './Icon.svelte'
  import Menu, { type MenuEntry } from './Menu.svelte'
  import NameField from './NameField.svelte'
  import Switch from './Switch.svelte'

  const config = $derived(studio.config ?? emptyConfig())
  const curves = $derived(behaviors(config))
  const colorOf = $derived(new Map(curves.map((b, i) => [b.item.name, curveColor(i)])))
  const outputs = $derived(studio.hardware?.Control ?? [])
  const unused = $derived(outputs.filter((o) => !config.Control.some((c) => c.id === o.id)))

  const addMenu: MenuEntry[] = $derived(
    groupByDevice(unused).flatMap((group) => [
      { heading: group.label },
      ...group.items.map((o) => ({
        label: shortName(o),
        onclick: () => studio.edit((c) => addControl(c, o)),
      })),
    ]),
  )

  function setInput(index: number, value: string) {
    studio.edit((c) => {
      const control = c.Control[index]
      if (!value) delete control.input
      else {
        // Picking a curve for a fan that was off means wanting it on.
        if (!control.input) control.active = true
        control.input = value
      }
    })
  }

  function setOutput(index: number, id: string) {
    studio.edit((c) => {
      if (id) c.Control[index].id = id
      else delete c.Control[index].id
    })
  }

  function outputLabel(control: Control): string {
    const output = outputs.find((o) => o.id === control.id)
    if (!output) return control.id ? (studio.hardware ? 'Not on this computer' : control.id) : 'No output'
    return `${shortName(output)} · ${deviceOf(output)}`
  }

  function remove(index: number) {
    const name = config.Control[index].name
    studio.edit((c) => removeNode(c, { kind: 'Control', index }))
    studio.toast('info', `Removed "${name}". fan-control will leave that fan alone.`, { label: 'Undo', run: () => studio.undo() })
  }
</script>

<section class="panel">
  <div class="head">
    <h2 class="panel-title">Fans <span class="count">{config.Control.length}</span></h2>
    <Menu
      label={unused.length ? 'Add a fan output' : outputs.length ? 'Every fan output is already listed' : 'fan-control has not listed any fan outputs yet'}
      icon="plus"
      small
      disabled={unused.length === 0}
      items={addMenu}
    />
  </div>

  {#if config.Control.length === 0}
    <p class="empty muted">
      {#if outputs.length}No fans in this configuration. Add the fan outputs you want fan-control to drive.{:else}No fans yet. Read the hardware list from fan-control to add your fan outputs.{/if}
    </p>
  {/if}

  <ul>
    {#each config.Control as control, index (index)}
      {@const color = control.input ? colorOf.get(control.input) : undefined}
      {@const issues = issuesFor(studio.issues, 'Control', index)}
      <li class="fan" class:off={!control.active}>
        <div class="top">
          <span class="dot" style:background={color ?? 'transparent'} style:border={color ? 'none' : '1.5px solid var(--border-strong)'}></span>
          <NameField value={control.name} nodeRef={{ kind: 'Control', index }} label="Fan name" />
          <Switch
            checked={control.active}
            label={control.active ? 'fan-control drives this fan' : 'fan-control leaves this fan alone'}
            onchange={(v) => studio.edit((c) => (c.Control[index].active = v))}
          />
          <Menu
            label="Fan actions"
            small
            items={[{ label: 'Remove from this configuration', icon: 'trash', danger: true, onclick: () => remove(index) }]}
          />
        </div>
        <label class="line">
          <span class="label">Follows</span>
          <select class="field" value={control.input ?? ''} onchange={(e) => setInput(index, e.currentTarget.value)}>
            <option value="">Nothing (left alone)</option>
            {#if control.input && !curves.some((b) => b.item.name === control.input)}
              <option value={control.input}>{control.input} (missing)</option>
            {/if}
            {#each curves as b (b.item.name)}
              <option value={b.item.name}>{b.item.name} · {BEHAVIOR_LABELS[b.ref.kind as keyof typeof BEHAVIOR_LABELS]}</option>
            {/each}
          </select>
        </label>
        <label class="line">
          <span class="label">Output</span>
          <select class="field output" value={control.id ?? ''} title={outputLabel(control)} onchange={(e) => setOutput(index, e.currentTarget.value)}>
            {#if !control.id}<option value="">None</option>{/if}
            {#if control.id && !outputs.some((o) => o.id === control.id)}
              <option value={control.id}>{studio.hardware ? `Not on this computer (${control.id})` : control.id}</option>
            {/if}
            {#each groupByDevice(outputs) as group (group.label)}
              <optgroup label={group.label}>
                {#each group.items as o (o.id)}
                  {@const user = config.Control.find((c, i) => i !== index && c.id === o.id)}
                  <option value={o.id}>{shortName(o)}{user ? `  (also ${user.name})` : ''}</option>
                {/each}
              </optgroup>
            {/each}
          </select>
        </label>
        {#if !control.active}
          <p class="note muted">Off · left to the motherboard</p>
        {/if}
        {#each issues as issue, i (i)}
          <div class="issue {issue.severity}"><Icon name={issue.severity === 'error' ? 'error' : 'warning'} size={14} /><span>{issue.message}</span></div>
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
  .fan {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }
  .fan.off .top :global(.name) {
    color: var(--muted);
  }
  .top {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .line {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .line .label {
    width: 52px;
    flex: none;
    padding-left: 17px;
  }
  .line select {
    flex: 1;
    height: 28px;
    font-size: 13px;
  }
  .output {
    color: var(--text-2);
    font-size: 13px;
  }
  .note {
    margin: 0 0 0 17px;
    font-size: 12.5px;
  }
  .issue {
    margin-left: 17px;
  }
  .empty {
    margin: 0;
    font-size: 13px;
  }
</style>
