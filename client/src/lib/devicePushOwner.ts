/** Which signed-in account this browser's push subscription delivers to. */
export const PUSH_OWNER_KEY = "mpm.push.owner";
/** The account that had notifications on before it signed out of this browser. */
export const PUSH_RESTORE_KEY = "mpm.push.restore";

export function recordPushOwner(accountId: string | null | undefined): void {
  if (!accountId) return;
  localStorage.setItem(PUSH_OWNER_KEY, accountId);
  localStorage.removeItem(PUSH_RESTORE_KEY);
}

/** The member turned notifications off, so nothing should switch them back on. */
export function forgetPushDevice(): void {
  localStorage.removeItem(PUSH_OWNER_KEY);
  localStorage.removeItem(PUSH_RESTORE_KEY);
}
