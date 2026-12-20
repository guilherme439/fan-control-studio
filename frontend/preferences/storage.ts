// Preferences, kept on this computer in the window's local storage and never
// in a configuration file. Losing one is no reason to fail, so reading and
// writing them never throws.

export function loadPreference<T extends object>(key: string, fallback: T): T {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null')
    return saved && typeof saved === 'object' ? saved : fallback
  } catch {
    return fallback
  }
}

export function storePreference(key: string, value: unknown): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value))
  } catch {
    // Kept for this session only.
  }
}

/** Preferences per configuration, by configuration name. A key saved as
 * `<installation>/<name>` is read as `<name>`: configuration names have no slash. */
export function loadPerConfig<T>(key: string): Record<string, T> {
  const saved = loadPreference<Record<string, T>>(key, {})
  const byName: Record<string, T> = {}
  for (const [savedKey, value] of Object.entries(saved)) {
    byName[savedKey.slice(savedKey.indexOf('/') + 1)] = value
  }
  return byName
}
