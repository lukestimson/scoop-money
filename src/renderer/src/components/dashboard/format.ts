const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

/** Aggregates read in whole dollars; individual transactions keep cents. */
export function formatWhole(cents: number): string {
  return whole.format(Math.round(cents / 100))
}

export function formatSignedWhole(cents: number): string {
  const rounded = Math.round(cents / 100)
  if (rounded === 0) return whole.format(0)
  return `${rounded > 0 ? '+' : '-'}${whole.format(Math.abs(rounded))}`
}

export function formatAxis(cents: number): string {
  const dollars = cents / 100
  return Math.abs(dollars) < 1000 ? `$${Math.round(dollars)}` : `$${compact.format(dollars)}`
}

export function formatShare(share: number): string {
  if (share > 0 && share < 0.01) return '<1%'
  return `${Math.round(share * 100)}%`
}
