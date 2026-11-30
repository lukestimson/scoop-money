export type WorthCategory =
  | "savings"
  | "cash"
  | "investments"
  | "crypto"
  | "debt";
export interface WorthAccount {
  id: string;
  name: string;
  institution: string;
  providerItemId?: string;
  mask: string | null;
  category: WorthCategory | "other";
  amount: number | null; // USD cents; debt is a signed amount owed
  currency: string | null;
  source: "plaid" | "manual";
  fetchedAt: string | null;
  balanceUpdatedAt: string | null;
  stale: boolean;
  error: string | null;
}
export interface WorthPoint {
  day: string;
  recordedAt: string;
  assets: number;
  debt: number;
  netWorth: number;
}
export interface NetWorthState {
  accounts: WorthAccount[];
  history: WorthPoint[];
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  errors: string[];
}
export interface ManualWorthInput {
  id?: string;
  name: string;
  institution: string;
  category: WorthCategory;
  amount: number; // USD cents
}
