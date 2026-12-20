// Adding and ordering fans. The order is the one fan-control's file and the
// fan list show them in.

import type { HardwarePart, ItemRef, StudioConfig } from './config'
import { uniqueName } from './names'

/** A fan for a hardware fan output, driven by fan-control. */
export function addFan(config: StudioConfig, output: HardwarePart): ItemRef {
  config.fans.push({ name: uniqueName(config, output.name), output: output.id, driven: true })
  return { list: 'fans', index: config.fans.length - 1 }
}

export function moveFan(config: StudioConfig, from: number, to: number): void {
  const [fan] = config.fans.splice(from, 1)
  config.fans.splice(to, 0, fan)
}
