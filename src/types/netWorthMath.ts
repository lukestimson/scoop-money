import type { WorthAccount } from "./netWorth.ts";

export function worthTotals(accounts: WorthAccount[]) {
  let assets = 0,
    debt = 0;
  let complete = accounts.length > 0;
  for (const account of accounts) {
    if (
      account.amount === null ||
      account.stale ||
      account.currency !== "USD" ||
      account.category === "other"
    ) {
      complete = false;
      continue;
    }
    if (account.category === "debt") debt += account.amount;
    else assets += account.amount;
  }
  return { assets, debt, netWorth: assets - debt, complete };
}
