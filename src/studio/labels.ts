// What the studio calls each kind of item.

import type { CurveShape, ItemRef, StudioConfig } from './config'

export interface ShapeLabels {
  /** Its short name, as a card's badge shows it. */
  label: string
  /** What it looks like, in a few words. */
  hint: string
  /** What a sentence calls it. */
  noun: string
  /** The name a new one starts with. */
  newName: string
}

export const CURVE_SHAPES: Record<CurveShape, ShapeLabels> = {
  points: { label: 'Curve', hint: 'any number of points', noun: 'Curve', newName: 'New curve' },
  line: { label: 'Linear', hint: 'a straight line', noun: 'Linear curve', newName: 'New linear curve' },
  twoSpeed: { label: 'Two-speed', hint: 'idle and load', noun: 'Two-speed curve', newName: 'New two-speed curve' },
  fixed: { label: 'Fixed speed', hint: 'always the same', noun: 'Fixed speed', newName: 'Fixed speed' },
}

/** What a sentence calls the item at `ref`. */
export function itemLabel(config: StudioConfig, ref: ItemRef): string {
  switch (ref.list) {
    case 'fans':
      return 'Fan'
    case 'speedSensors':
      return 'Speed sensor'
    case 'temperatures':
      return config.temperatures[ref.index].type === 'sensor' ? 'Temperature' : 'Combined temperature'
    case 'curves':
      return CURVE_SHAPES[config.curves[ref.index].shape].noun
  }
}
