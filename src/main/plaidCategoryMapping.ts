import type { PlaidMerchantRule } from '../types/plaidImport.ts'

export const plaidMerchantKey = (description: string): string =>
  description.toLowerCase().replace(/[^a-z0-9]/g, '')

// A later month must never silently replace a merchant's earlier classification.
export function mergePlaidMerchantRules(...batches: PlaidMerchantRule[][]): PlaidMerchantRule[] {
  const merged = new Map<string, PlaidMerchantRule>()
  for (const rule of batches.flat()) {
    const previous = merged.get(rule.match_text)
    if (previous && previous.mapped_category !== rule.mapped_category)
      throw new Error(`Conflicting CSV categories for merchant ${rule.match_text}: ${previous.mapped_category} / ${rule.mapped_category}. No rules saved.`)
    if (!previous) merged.set(rule.match_text, rule)
  }
  return [...merged.values()]
}

// This is an application translation, not an official Plaid-to-Capital One map.
// Keep ambiguous domains (generic services, home repair, transfers) unmapped.
// Merchant-specific CSV calibration and the user's existing rules take precedence.
const CATEGORY_DEFAULTS: Record<string, string> = {
  FOOD_AND_DRINK_RESTAURANT: 'Dining',
  FOOD_AND_DRINK_FAST_FOOD: 'Dining',
  FOOD_AND_DRINK_COFFEE: 'Dining', // Capital One CSV uses Dining; CAFE rules still override.
  FOOD_AND_DRINK_OTHER_FOOD_AND_DRINK: 'Dining',
  TRANSPORTATION_GAS: 'Gas/Automotive',
  TRANSPORTATION_TAXIS_AND_RIDE_SHARES: 'Transportation',
  TRANSPORTATION_PUBLIC_TRANSIT: 'Transportation',
  TRANSPORTATION_OTHER_TRANSPORTATION: 'Transportation',
  GENERAL_MERCHANDISE_ONLINE_MARKETPLACES: 'Shopping',
  GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES: 'Shopping',
  GENERAL_MERCHANDISE_CONVENIENCE_STORES: 'Shopping',
  GENERAL_MERCHANDISE_ELECTRONICS: 'Shopping',
  GENERAL_MERCHANDISE_SUPERSTORES: 'Shopping',
  HOME_IMPROVEMENT_HARDWARE: 'Shopping',
  HOME_IMPROVEMENT_FURNITURE: 'Shopping',
  TRAVEL_FLIGHTS: 'Airfare',
  BANK_FEES_OTHER_BANK_FEES: 'Fee/Interest Charge'
}

export function resolvePlaidCategory(
  description: string,
  detailed: string,
  rules: PlaidMerchantRule[]
): { category: string; evidence: string } | null {
  const merchant = rules.find(
    (rule) => rule.match_text === plaidMerchantKey(description)
  )
  if (merchant)
    return {
      category: merchant.mapped_category,
      evidence: 'Matched to your Capital One CSV'
    }
  const category = CATEGORY_DEFAULTS[detailed]
  return category
    ? { category, evidence: 'Plaid category translation; application default' }
    : null
}
