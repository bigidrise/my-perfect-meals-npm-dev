/**
 * Lets the Development Test Harness insert, and on reset delete, its own
 * simulated accounts without switching off the billing write guard.
 *
 * A write is allowed only when all of these hold:
 *   - the request passed the harness's operator check (founder/admin/sandbox);
 *   - the harness registered the exact disposable email it is creating;
 *   - the statement is a plain single-row INSERT into users for that email,
 *     with no Stripe identifier.
 * An email suffix alone grants nothing. Deletion is separate: only the exact
 * account IDs a journey reset verified, by user ID or business owner ID.
 * Updates, upserts and every billing table remain blocked.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { isDevTestHarnessEnabled, isDisposableDevTestEmail } from "./devTestGuard";

const operator = new AsyncLocalStorage<string>();
const account = new AsyncLocalStorage<string>();

/** Called only by the harness router, after it has authorized the operator. */
export function runAsHarnessOperator<T>(operatorId: string, next: () => T): T {
  return operator.run(operatorId, next);
}

export function withHarnessBillingGrant<T>(email: string, insert: () => Promise<T>): Promise<T> {
  if (!operator.getStore() || !isDevTestHarnessEnabled() || !isDisposableDevTestEmail(email)) {
    return insert(); // no grant: the guard decides as usual
  }
  return account.run(email, insert);
}

export function harnessBillingInsertAllowed(text: string, values: readonly unknown[]): boolean {
  const email = account.getStore();
  if (!email || !operator.getStore() || !isDevTestHarnessEnabled()) return false;
  const match = text.match(/^\s*insert into "users" \(([^()]+)\) values \(([^()]+)\)(?: returning [^;()]+)?\s*$/i);
  if (!match) return false;
  const columns = match[1].split(",").map(column => column.trim().replace(/"/g, "").toLowerCase());
  const tokens = match[2].split(",").map(token => token.trim().toLowerCase());
  if (columns.length !== tokens.length) return false;
  const value = (index: number) => {
    if (tokens[index] === "default") return null;
    const parameter = tokens[index].match(/^\$(\d+)$/);
    return parameter ? values[Number(parameter[1]) - 1] : undefined;
  };
  return columns.includes("email") && value(columns.indexOf("email")) === email &&
    columns.every((column, index) => !/stripe/.test(column) || value(index) === null);
}

const doomed = new AsyncLocalStorage<ReadonlySet<string>>();

/** For a journey reset, after the caller loaded each account from the database. */
export function withHarnessDeletionGrant<T>(
  accounts: ReadonlyArray<{ id: string; email: string }>,
  remove: () => Promise<T>,
): Promise<T> {
  if (!operator.getStore() || !isDevTestHarnessEnabled() || !accounts.length ||
      !accounts.every(row => isDisposableDevTestEmail(row.email))) {
    return remove(); // no grant: the guard decides as usual
  }
  return doomed.run(new Set(accounts.map(row => row.id)), remove);
}

export function harnessBillingDeleteAllowed(text: string, values: readonly unknown[]): boolean {
  const ids = doomed.getStore();
  if (!ids || !operator.getStore() || !isDevTestHarnessEnabled()) return false;
  const parameters = "(?:= \\$\\d+|in \\(\\$\\d+(?:, \\$\\d+)*\\))";
  const statement = new RegExp(
    `^delete from (?:"users" where "users"\\."id"|"businesses" where "businesses"\\."owner_user_id") ${parameters}$`);
  return statement.test(text) && values.length > 0 &&
    values.every(value => typeof value === "string" && ids.has(value));
}
