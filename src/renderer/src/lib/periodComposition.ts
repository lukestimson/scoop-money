export type CompositionItem = { label: string; cents: number; share: number }

/** Net each group before computing shares. Signed offsets cannot occupy a positive-width segment. */
export function buildPeriodComposition(
  rows: Iterable<{ label: string; cents: number }>
) {
  const totals = new Map<string, number>()
  for (const row of rows) {
    const label = row.label.trim() || 'Uncategorized'
    totals.set(label, (totals.get(label) ?? 0) + row.cents)
  }
  const positiveTotal = [...totals.values()].reduce(
    (sum, cents) => sum + Math.max(0, cents),
    0
  )
  const items: CompositionItem[] = [...totals.entries()]
    .filter(([, cents]) => cents !== 0)
    .map(([label, cents]) => ({
      label,
      cents,
      share: cents > 0 && positiveTotal > 0 ? cents / positiveTotal : 0
    }))
    .sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label))
  return {
    items,
    positiveTotal,
    total: [...totals.values()].reduce((sum, cents) => sum + cents, 0),
    hasOffsets: items.some((item) => item.cents < 0)
  }
}
