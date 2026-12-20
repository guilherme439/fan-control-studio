<script lang="ts">
  // The fans: which curve sets each one's speed. Fans are linked to curves
  // here, and only here.

  import { tick } from 'svelte'
  import { addFan, moveFan } from '../../studio/fans'
  import { groupByDevice } from '../../studio/hardware'
  import { studio } from '../../studio/studio.svelte'
  import Icon from '../controls/Icon.svelte'
  import Menu, { type MenuEntry } from '../controls/Menu.svelte'
  import FanCard from './FanCard.svelte'
  import { ListDrag } from './listDrag.svelte'

  const fans = $derived(studio.config?.fans ?? [])
  const outputs = $derived(studio.hardware?.outputs ?? [])
  const unused = $derived(outputs.filter((output) => !fans.some((fan) => fan.output === output.id)))

  const addMenu: MenuEntry[] = $derived(
    groupByDevice(unused).flatMap((group) => [
      { heading: group.label },
      ...group.parts.map((output) => ({
        label: output.shortName,
        onclick: () => studio.edit((config) => addFan(config, output)),
      })),
    ]),
  )

  let list = $state<HTMLUListElement>()
  const drag = new ListDrag((from, to) => studio.edit((config) => moveFan(config, from, to)))

  function startDrag(e: PointerEvent, index: number) {
    if (!list) return
    drag.start(e, index, [...list.querySelectorAll<HTMLElement>(':scope > .fan')], list)
  }

  /** Moves a fan one place up or down, keeping the keyboard on its handle. */
  async function step(index: number, by: -1 | 1) {
    const to = index + by
    if (to < 0 || to >= fans.length) return
    studio.edit((config) => moveFan(config, index, to))
    await tick()
    list?.querySelectorAll<HTMLElement>('.grip:not([tabindex="-1"])')[to]?.focus()
  }
</script>

<section class="panel">
  <div class="head">
    <h2 class="panel-title">Fans <span class="count">{fans.length}</span></h2>
    <Menu
      label={unused.length ? 'Add a fan output' : outputs.length ? 'Every fan output is already listed' : 'fan-control has not listed any fan outputs yet'}
      icon="plus"
      small
      disabled={unused.length === 0}
      items={addMenu}
    />
  </div>

  {#if fans.length === 0}
    <p class="empty muted">
      {#if outputs.length}No fans in this configuration. Add the fan outputs you want fan-control to drive.{:else}No fans yet. Read the hardware list from fan-control to add your fan outputs.{/if}
    </p>
  {/if}

  <ul class="fans" bind:this={list}>
    {#if drag.landing}
      <li class="landing" aria-hidden="true" style:top="{drag.landing.top}px" style:height="{drag.landing.height}px"></li>
    {/if}
    {#each fans as fan, index (index)}
      <FanCard {fan} {index} {drag} onstart={(e) => startDrag(e, index)} onstep={(by) => step(index, by)} />
    {/each}
  </ul>

  {#if unused.length}
    <h3 class="panel-title unused-title">Not in this configuration <span class="count">{unused.length}</span></h3>
    <ul>
      {#each unused as output (output.id)}
        <li class="unused">
          <span class="dot"></span>
          <span class="unused-name">{output.shortName}</span>
          <span class="unused-device">{output.device}</span>
          <button class="btn small ghost" onclick={() => studio.edit((config) => addFan(config, output))}><Icon name="plus" size={14} /> Add</button>
        </li>
      {/each}
    </ul>
  {/if}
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
  .fans {
    position: relative;
  }
  .landing {
    position: absolute;
    left: 0;
    right: 0;
    border: 1.5px dashed var(--accent);
    border-radius: var(--radius);
    background: var(--accent-soft);
  }
  .empty {
    margin: 0;
    font-size: 13px;
  }
  .unused-title {
    margin-top: 6px;
  }
  .unused {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 6px 4px 12px;
    border: 1px dashed var(--border);
    border-radius: var(--radius);
    color: var(--muted);
    font-size: 13px;
  }
  .unused .dot {
    border: 1.5px solid var(--border);
  }
  .unused-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .unused-device {
    flex: none;
    font-size: 12px;
  }
</style>
