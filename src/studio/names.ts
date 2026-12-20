// Names, and the links they make: a fan names the curve it uses, a curve the
// temperature it follows, a combined temperature the ones it combines.
// Renaming an item renames the links to it, and removing one removes them.

import { resolve } from '../fan-control/links'
import { allItems, isFollowing, itemAt, sameRef, type ItemRef, type StudioConfig } from './config'

/** The names the item at `ref` links to. */
export function linksOf(config: StudioConfig, ref: ItemRef): string[] {
  switch (ref.list) {
    case 'fans': {
      const curve = config.fans[ref.index].curve
      return curve ? [curve] : []
    }
    case 'curves': {
      const curve = config.curves[ref.index]
      return isFollowing(curve) && curve.temperature ? [curve.temperature] : []
    }
    case 'temperatures': {
      const temperature = config.temperatures[ref.index]
      return temperature.type === 'combined' ? [...temperature.of] : []
    }
    case 'speedSensors':
      return []
  }
}

/** Every item that links to `name`. */
export function usersOf(config: StudioConfig, name: string): ItemRef[] {
  return allItems(config)
    .map(({ ref }) => ref)
    .filter((ref) => linksOf(config, ref).includes(name))
}

export function isNameTaken(config: StudioConfig, name: string, except?: ItemRef): boolean {
  return allItems(config).some(({ ref, item }) => item.name === name && !(except && sameRef(ref, except)))
}

/** `base`, or `base 2`, `base 3`... whichever is free. */
export function uniqueName(config: StudioConfig, base: string): string {
  const stem = base.trim() || 'Unnamed'
  if (!isNameTaken(config, stem)) return stem
  for (let number = 2; ; number++) {
    const candidate = `${stem} ${number}`
    if (!isNameTaken(config, candidate)) return candidate
  }
}

/** Renames an item and the links that reach it. With a name two items share,
 * links reach only one of them, and only those follow. */
export function rename(config: StudioConfig, ref: ItemRef, newName: string): void {
  const item = itemAt(config, ref)
  const oldName = item.name
  if (oldName === newName) return
  const reached = resolve(config, oldName)
  const linksReachIt = reached !== undefined && sameRef(reached, ref)
  item.name = newName
  if (linksReachIt) replaceLinks(config, oldName, newName)
}

/** Removes an item, and the links to its name unless another item answers to it. */
export function remove(config: StudioConfig, ref: ItemRef): void {
  const name = itemAt(config, ref).name
  config[ref.list].splice(ref.index, 1)
  if (!isNameTaken(config, name)) replaceLinks(config, name, undefined)
}

function replaceLinks(config: StudioConfig, from: string, to: string | undefined): void {
  for (const fan of config.fans) {
    if (fan.curve !== from) continue
    if (to === undefined) delete fan.curve
    else fan.curve = to
  }
  for (const curve of config.curves) {
    if (!isFollowing(curve) || curve.temperature !== from) continue
    if (to === undefined) delete curve.temperature
    else curve.temperature = to
  }
  for (const temperature of config.temperatures) {
    if (temperature.type !== 'combined') continue
    temperature.of = temperature.of.flatMap((name) => (name !== from ? [name] : to === undefined ? [] : [to]))
  }
}
