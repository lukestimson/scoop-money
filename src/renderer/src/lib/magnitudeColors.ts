/**
 * Single-hue magnitude colors for ranked bars: the largest value gets the deepest,
 * most saturated step, and smaller values fade toward the chart surface in direct
 * proportion to their share of the largest value.
 */

export type MagnitudeHue = 'green' | 'red'

type Step = { l: number; c: number }
type Scale = { hue: number; light: { low: Step; high: Step }; dark: { low: Step; high: Step } }

// OKLCH endpoints. The low end stays visible on the surface; the high end is the deep, vivid step.
const SCALES: Record<MagnitudeHue, Scale> = {
  green: {
    hue: 152,
    light: { low: { l: 0.88, c: 0.05 }, high: { l: 0.45, c: 0.15 } },
    dark: { low: { l: 0.36, c: 0.04 }, high: { l: 0.62, c: 0.17 } }
  },
  red: {
    hue: 25,
    light: { low: { l: 0.88, c: 0.05 }, high: { l: 0.5, c: 0.2 } },
    dark: { low: { l: 0.36, c: 0.05 }, high: { l: 0.62, c: 0.2 } }
  }
}

const round = (value: number, places: number): number => Number(value.toFixed(places))

function interpolate(low: Step, high: Step, t: number, hue: number): string {
  const l = low.l + (high.l - low.l) * t
  const c = low.c + (high.c - low.c) * t
  return `oklch(${round(l, 3)} ${round(c, 3)} ${hue})`
}

/** `ratio` is the value divided by the largest value in the chart (clamped to 0..1). */
export function magnitudeColors(hue: MagnitudeHue, ratio: number): { light: string; dark: string } {
  const t = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0))
  const scale = SCALES[hue]
  return {
    light: interpolate(scale.light.low, scale.light.high, t, scale.hue),
    dark: interpolate(scale.dark.low, scale.dark.high, t, scale.hue)
  }
}
