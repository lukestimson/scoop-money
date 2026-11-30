/**
 * Layout for a ranked list the user drags open. Each STEP of drag reveals one more
 * row, but the list only grows by STEP while a row is ROW_HEIGHT tall, so rows get
 * shorter as more appear, down to MIN_ROW_HEIGHT once every row is showing.
 */

export const BASE_ROWS = 4
export const ROW_HEIGHT = 32
export const STEP = 18
export const MIN_ROW_HEIGHT = 22

export interface ExpandLayout {
  /** Ranked rows shown individually. */
  visible: number
  /** Whether a rolled-up "Other" row follows them. */
  hasRest: boolean
  rowHeight: number
  listHeight: number
  /** Drag distance at which every row is showing. Zero when the list cannot expand. */
  maxExtra: number
}

export function expandLayout(total: number, extra: number): ExpandLayout {
  const baseVisible = Math.min(total, BASE_ROWS)
  const baseRows = baseVisible + (total > BASE_ROWS ? 1 : 0)
  const baseHeight = baseRows * ROW_HEIGHT
  const maxExtra = Math.max(0, total - BASE_ROWS) * STEP
  const clamped = Math.min(maxExtra, Math.max(0, Number.isFinite(extra) ? extra : 0))
  const visible = Math.min(total, baseVisible + Math.floor(clamped / STEP))
  const hasRest = total > visible
  const rows = visible + (hasRest ? 1 : 0)
  // Height follows the drag continuously, but stops one step early: the last step only
  // swaps "Other" for the final row, so it must not add space.
  const listHeight = baseHeight + Math.min(clamped, Math.max(0, total - BASE_ROWS - 1) * STEP)
  const rowHeight = rows > 0 ? Math.max(MIN_ROW_HEIGHT, Math.min(ROW_HEIGHT, listHeight / rows)) : ROW_HEIGHT
  return { visible, hasRest, rowHeight, listHeight: rows * rowHeight, maxExtra }
}
