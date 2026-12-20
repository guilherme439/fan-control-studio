import { describe, expect, it } from 'vitest'
import { configNameProblem } from './configNames'

describe('configNameProblem', () => {
  it('accepts a plain name, and one that differs only in case from a name not taken', () => {
    expect(configNameProblem('Quiet night', ['Loud'])).toBeNull()
    expect(configNameProblem('x'.repeat(100), [])).toBeNull()
  })

  it('refuses names fan-control or the file system cannot use', () => {
    for (const name of ['', '   ', ' Quiet', 'Quiet ', 'Quiet.', 'a/b', 'a\\b', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b', 'a|b']) {
      expect(configNameProblem(name, []), JSON.stringify(name)).not.toBeNull()
    }
    expect(configNameProblem('Settings', [])).toBe('fan-control uses that name for its own file.')
    expect(configNameProblem('hardware', [])).toBe('fan-control uses that name for its own file.')
    for (const name of ['CON', 'nul', 'com1', 'LPT9']) expect(configNameProblem(name, [])).toBe('Windows reserves that name.')
    expect(configNameProblem('x'.repeat(101), [])).toBe('Keep it under 100 characters.')
  })

  it('refuses a name taken in any case, since Windows file names ignore case', () => {
    expect(configNameProblem('QUIET', ['Quiet'])).toBe('There is already a configuration with that name.')
  })

  it('does not mistake a name that merely starts like a reserved one', () => {
    expect(configNameProblem('console', [])).toBeNull()
    expect(configNameProblem('settings backup', [])).toBeNull()
  })
})
