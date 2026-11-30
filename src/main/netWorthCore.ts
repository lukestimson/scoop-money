import type { PlaidAccountSnapshot } from "../types/plaid.ts";
import type {
  NetWorthState,
  WorthPoint,
  ManualWorthInput,
} from "../types/netWorth.ts";

import { worthTotals } from "../types/netWorthMath.ts";
export { worthTotals } from "../types/netWorthMath.ts";

function cents(value: number | null): number | null {
  if (
    value === null ||
    !Number.isFinite(value) ||
    !Number.isSafeInteger(Math.round(value * 100))
  )
    return null;
  return Math.round(value * 100);
}

export function mergeWorthSnapshot(
  previous: NetWorthState,
  snapshot: PlaidAccountSnapshot,
): NetWorthState {
  const accounts = previous.accounts.filter((a) => a.source === "manual");
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const item of [...snapshot.items].sort(
    (a, b) => Number(!!a.error) - Number(!!b.error),
  )) {
    if (item.error) {
      errors.push(`${item.institution}: ${item.error}`);
      accounts.push(
        ...previous.accounts
          .filter(
            (a) =>
              a.source === "plaid" &&
              !seen.has(a.id) &&
              (a.providerItemId
                ? a.providerItemId === item.itemId
                : a.institution === item.institution),
          )
          .map((a) => ({ ...a, stale: true, error: item.error })),
      );
      for (const account of accounts) seen.add(account.id);
      continue;
    }
    for (const account of item.accounts) {
      if (seen.has(account.id)) continue;
      seen.add(account.id);
      const category =
        account.type === "investment" || account.type === "brokerage"
          ? account.subtype === "crypto exchange"
            ? "crypto"
            : "investments"
          : account.type === "credit" || account.type === "loan"
            ? "debt"
            : account.type === "depository"
              ? account.subtype === "savings" || account.subtype === "cd"
                ? "savings"
                : "cash"
              : "other";
      accounts.push({
        id: account.id,
        name: account.name,
        institution: item.institution,
        providerItemId: item.itemId,
        mask: account.mask,
        category,
        amount: cents(account.current),
        currency: account.currency ?? account.unofficialCurrency,
        source: "plaid",
        fetchedAt: snapshot.fetchedAt,
        balanceUpdatedAt: account.balanceUpdatedAt,
        stale: false,
        error: null,
      });
    }
  }
  const totals = worthTotals(accounts);
  return {
    ...previous,
    accounts,
    errors,
    lastAttemptAt: snapshot.fetchedAt,
    lastSuccessAt:
      errors.length === 0 && totals.complete
        ? snapshot.fetchedAt
        : previous.lastSuccessAt,
  };
}

export function recordWorthPoint(
  state: NetWorthState,
  now = new Date(),
): NetWorthState {
  const totals = worthTotals(state.accounts);
  if (!totals.complete || state.errors.length) return state;
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const point: WorthPoint = {
    day,
    recordedAt: now.toISOString(),
    assets: totals.assets,
    debt: totals.debt,
    netWorth: totals.netWorth,
  };
  // One honest closing/latest snapshot per local calendar day. No fabricated backfill.
  return {
    ...state,
    history: [...state.history.filter((p) => p.day !== day), point].sort(
      (a, b) => a.day.localeCompare(b.day),
    ),
  };
}

export function validateManualWorth(input: ManualWorthInput): ManualWorthInput {
  if (
    !input ||
    typeof input.name !== "string" ||
    !input.name.trim() ||
    input.name.length > 100 ||
    typeof input.institution !== "string" ||
    input.institution.length > 100 ||
    !["savings", "cash", "investments", "crypto", "debt"].includes(
      input.category,
    ) ||
    !Number.isSafeInteger(input.amount) ||
    Math.abs(input.amount) > 1e14 ||
    (input.category !== "debt" && input.amount < 0) ||
    (input.id !== undefined &&
      (typeof input.id !== "string" || !input.id.startsWith("manual:")))
  ) {
    throw new Error(
      "Enter an account name, category, and valid dollar balance.",
    );
  }
  return {
    ...input,
    name: input.name.trim(),
    institution: input.institution.trim(),
  };
}
