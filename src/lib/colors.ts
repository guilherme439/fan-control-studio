// Curve colors, shared by a curve's chart and the fans that use it.
// Distinct from each other and readable on both themes.
export const PALETTE = [
  '#5b8cff',
  '#f28c38',
  '#3ccf8e',
  '#e8596b',
  '#a77bf3',
  '#e6c229',
  '#2fc0d6',
  '#ef6fb6',
  '#9bcf4c',
  '#c99a6b',
]

/** A color for every curve: the one it was given before, if any, and for
 * the rest the color fewest curves have (the first such, in palette order).
 * So a curve keeps its color as others come and go, and new ones differ
 * from the existing ones while the palette lasts. */
export function assignColors(names: string[], given: Record<string, string>): Map<string, string> {
  const colors = new Map<string, string>()
  const uses = new Map<string, number>(PALETTE.map((c) => [c, 0]))
  for (const name of names) {
    const color = given[name]
    if (color) {
      colors.set(name, color)
      uses.set(color, (uses.get(color) ?? 0) + 1)
    }
  }
  for (const name of names) {
    if (colors.has(name)) continue
    let best = PALETTE[0]
    for (const c of PALETTE) if (uses.get(c)! < uses.get(best)!) best = c
    colors.set(name, best)
    uses.set(best, uses.get(best)! + 1)
  }
  return colors
}
