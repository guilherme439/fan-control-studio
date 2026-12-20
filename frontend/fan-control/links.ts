// How fan-control resolves the links between items: which item a name
// reaches, and which items an item may follow.

import { allItems, type ItemRef, type StudioConfig } from '../studio/config'
import type { Kind } from './schema'

/** The order fan-control adds items in when it loads a file. A name two items
 * share reaches the first in this order. */
const LOAD_ORDER: Kind[] = ['Fan', 'Temp', 'CustomTemp', 'Flat', 'Linear', 'Target', 'Graph', 'Control']

/** The kinds each kind may follow (fan-control's `allowed_dep`). */
const MAY_FOLLOW: Record<Kind, Kind[]> = {
  Control: ['Flat', 'Graph', 'Target', 'Linear'],
  Graph: ['Temp', 'CustomTemp'],
  Linear: ['Temp', 'CustomTemp'],
  Target: ['Temp', 'CustomTemp'],
  CustomTemp: ['Temp'],
  Fan: [],
  Temp: [],
  Flat: [],
}

const CURVE_KINDS = { points: 'Graph', line: 'Linear', twoSpeed: 'Target', fixed: 'Flat' } as const

/** What fan-control calls the item at `ref`. */
export function kindAt(config: StudioConfig, ref: ItemRef): Kind {
  switch (ref.list) {
    case 'fans':
      return 'Control'
    case 'speedSensors':
      return 'Fan'
    case 'temperatures':
      return config.temperatures[ref.index].type === 'sensor' ? 'Temp' : 'CustomTemp'
    case 'curves':
      return CURVE_KINDS[config.curves[ref.index].shape]
  }
}

/** The item a link to `name` reaches. */
export function resolve(config: StudioConfig, name: string): ItemRef | undefined {
  const named = allItems(config).filter(({ item }) => item.name === name)
  const rank = (ref: ItemRef) => LOAD_ORDER.indexOf(kindAt(config, ref))
  let reached: ItemRef | undefined
  for (const { ref } of named) {
    if (!reached || rank(ref) < rank(reached)) reached = ref
  }
  return reached
}

export function mayFollow(config: StudioConfig, from: ItemRef, to: ItemRef): boolean {
  return MAY_FOLLOW[kindAt(config, from)].includes(kindAt(config, to))
}
