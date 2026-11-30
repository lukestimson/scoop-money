export interface PlaidImportPreview {
  reconciliation?: {
    csvRows: number
    matchedRows: number
    csvOnly: number
    plaidOnly: number
    matchedSpendingRows: number
    matchedSpendingCents: number
    categoryMatches: number
    dateDifferences: number
    csvOnlyRows: Array<{ description: string; date: string; amount: number }>
    extraPlaid: Array<{ description: string; date: string; amount: number }>
  }
  account: string
  localAccountId: number
  month: string
  fetchedAt: string
  rows: Array<{
    externalId: string
    date: string
    authorizedDate?: string | null
    description: string
    amount: number
    category: string
    evidence: string
    disposition: 'candidate' | 'review' | 'skipped'
    reason: string
    plaidCategory: string
  }>
  totals: {
    candidates: number
    review: number
    skipped: number
    netCents: number
  }
}

export interface PlaidMerchantRule {
  match_text: string
  mapped_category: string
  provenance: string
}

export interface PlaidTransactionRecord {
  transaction_id: string
  account_id: string
  name: string
  original_description?: string | null
  merchant_name?: string | null
  payment_meta?: { reason?: string | null; payee?: string | null; payer?: string | null; reference_number?: string | null }
  amount: number
  iso_currency_code: string | null
  date: string
  authorized_date?: string | null
  pending: boolean
  personal_finance_category?: { primary: string; detailed: string } | null
}
