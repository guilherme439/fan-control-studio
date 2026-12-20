// What a configuration may be called. Its name is its file name in
// fan-control's folder, so the rules are the file system's and fan-control's.

const RESERVED_BY_FAN_CONTROL = /^(settings|hardware)$/i
const RESERVED_BY_WINDOWS = /^(con|prn|aux|nul|com\d|lpt\d)$/i
const NOT_IN_FILE_NAMES = /[/\\:*?"<>|]/
const MAX_LENGTH = 100

/** Why `name` cannot name a configuration, or null when it can. `taken` are
 * the names in use, compared ignoring case as Windows file names are. */
export function configNameProblem(name: string, taken: string[]): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Give it a name.'
  if (trimmed !== name || name.endsWith('.')) return 'No spaces at the ends, and no dot at the end.'
  if (NOT_IN_FILE_NAMES.test(name)) return 'Leave out / \\ : * ? " < > |'
  if (RESERVED_BY_FAN_CONTROL.test(name)) return 'fan-control uses that name for its own file.'
  if (RESERVED_BY_WINDOWS.test(name)) return 'Windows reserves that name.'
  if (name.length > MAX_LENGTH) return `Keep it under ${MAX_LENGTH} characters.`
  if (taken.some((other) => other.toLowerCase() === name.toLowerCase())) return 'There is already a configuration with that name.'
  return null
}
