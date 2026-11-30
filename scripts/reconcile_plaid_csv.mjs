// Read-only comparison using the same matching engine as the desktop preview.
// node --experimental-strip-types scripts/reconcile_plaid_csv.mjs CSV PREVIEW_JSON RULES_JSON OUTPUT_JSON
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { reconcileCapitalOneCsv } from '../src/main/plaidCsvReconciliation.ts'
const [csvPath, previewPath, rulesPath, outputPath] = process.argv.slice(2)
if (!outputPath)
  throw Error('Supply CSV, Plaid preview, Capital One rules, and output paths.')
const csv = readFileSync(csvPath, 'utf8')
const preview = JSON.parse(readFileSync(previewPath, 'utf8'))
const rules = JSON.parse(readFileSync(rulesPath, 'utf8'))
const comparison = reconcileCapitalOneCsv({
  csv,
  cardMask: '9518',
  month: preview.month,
  preview,
  rules,
  // For installations with general category rules, use the live bridge comparison.
  applyRules: () => null,
  provenance: `Capital One CSV ${preview.month} sha256:${createHash('sha256').update(csv).digest('hex')}`
})
writeFileSync(outputPath, JSON.stringify(comparison, null, 2), { mode: 0o600 })
console.log(JSON.stringify(comparison.reconciliation, null, 2))
