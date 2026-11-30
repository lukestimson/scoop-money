import type { PlaidTransactionRecord } from "./plaidImport";
export type AutoProvider = "capital_one" | "chase" | "venmo";
export interface ReviewResolution {
  id: string;
  action: "import" | "exclude" | "income" | "tip" | "restore";
  category?: string;
}
export interface AutoBinding {
  accountId: string;
  itemId: string;
  localAccountId: number;
  provider: AutoProvider;
  startDate: string;
  name: string;
}
export interface AutoRecord extends PlaidTransactionRecord {
  pending_transaction_id?: string | null;
}
export interface AutoBatch {
  added: AutoRecord[];
  modified: AutoRecord[];
  removed: Array<{ transaction_id: string; account_id?: string }>;
  next_cursor: string;
}
export interface AutoStatus {
  enabled: boolean;
  intervalHours: number;
  bindings: AutoBinding[];
  items: Array<{
    itemId: string;
    accountId: string;
    lastSync: number | null;
    error: string | null;
  }>;
  imported: number;
  incomeImported: number;
  undoCount: number;
  review: Array<{
    id: string;
    account: string;
    date: string;
    description: string;
    amount: number;
    category: string;
    reason: string;
    hasLedger: boolean;
  }>;
  excluded: Array<{
    id: string;
    account: string;
    date: string;
    description: string;
    amount: number;
    category: string;
    reason: string;
    hasLedger: boolean;
  }>;
}
