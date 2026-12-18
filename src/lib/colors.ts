// One color per curve, shared by its chart and the fans that follow it.
// Distinct from each other and readable on both themes.
const PALETTE = ['#5b8cff', '#f28c38', '#3ccf8e', '#e8596b', '#a77bf3', '#e6c229', '#2fc0d6', '#ef6fb6']

export function curveColor(index: number): string {
  return PALETTE[index % PALETTE.length]
}
