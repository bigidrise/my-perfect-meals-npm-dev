/**
 * Lets the Development Test Harness insert its own simulated paid accounts
 * without switching off the billing write guard.
 *
 * A write is allowed only when all of these hold:
 *   - the request passed the harness's operator check (founder/admin/sandbox);
 *   - the harness registered the exact disposable email it is creating;
 *   - the statement is a plain single-row INSERT into users for that email,
 *     with no Stripe identifier.
 * An email suffix alone grants nothing. Updates, deletes, upserts and every
 * billing table remain blocked.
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
