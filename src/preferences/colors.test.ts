import { describe, expect, it } from 'vitest'
import { PALETTE, assignColors } from './colors'

describe('assignColors', () => {
  it('colors a configuration seen for the first time in palette order', () => {
    expect([...assignColors(['a', 'b', 'c'], {}).values()]).toEqual(PALETTE.slice(0, 3))
  })

  it('keeps the colors curves were given when others are removed or added', () => {
    const first = assignColors(['a', 'b', 'c'], {})
    const given = Object.fromEntries(first)
    // "a" deleted: the others keep theirs.
    const after = assignColors(['b', 'c'], given)
    expect(after.get('b')).toBe(first.get('b'))
    expect(after.get('c')).toBe(first.get('c'))
    // A new curve takes the color nobody has, here the one "a" had.
    expect(assignColors(['b', 'c', 'd'], given).get('d')).toBe(PALETTE[0])
  })

  it('gives a new curve a color no other curve has while the palette lasts', () => {
    const given = { a: PALETTE[3], b: PALETTE[0] }
    const colors = assignColors(['a', 'b', 'new'], given)
    expect(colors.get('new')).toBe(PALETTE[1])
  })

  it('reuses the least used color once every color is taken', () => {
    const names = PALETTE.map((_, i) => `c${i}`)
    const given = Object.fromEntries(names.map((n, i) => [n, PALETTE[i]]))
    given.extra = PALETTE[0]
    expect(assignColors([...names, 'extra', 'new'], given).get('new')).toBe(PALETTE[1])
  })

  it('keeps a color chosen by hand, even one another curve has', () => {
    const colors = assignColors(['a', 'b'], { a: PALETTE[2], b: PALETTE[2] })
    expect(colors.get('a')).toBe(PALETTE[2])
    expect(colors.get('b')).toBe(PALETTE[2])
  })
})
