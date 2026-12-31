/**
 * Keeps this browser's notifications tied to whoever is signed in. Run whenever
 * the signed-in account is known to have changed: logout, idle timeout, expired
 * session, or another account signing in.
 */
import { apiUrl } from "./resolveApiBase";
import { getAuthHeaders } from "./auth";
import { enrollWebPush } from "@/services/mealReminderService";
import { PUSH_OWNER_KEY, PUSH_RESTORE_KEY, recordPushOwner } from "./devicePushOwner";

const post = (path: string, body: unknown) => fetch(apiUrl(path), {
  method: "POST",
  credentials: "include",
  headers: { "Content-Type": "application/json", ...getAuthHeaders() },
  body: JSON.stringify(body),
});

async function release(registration: any, subscription: any) {
  // Notifications already on screen belong to the previous account too.
  for (const shown of (await registration.getNotifications?.()) ?? []) shown.close();
  if (!subscription) return;
  // Ending it in the browser first works offline and after the session expired.
  await subscription.unsubscribe().catch(() => {});
  await post("/api/push/release", { endpoint: subscription.endpoint }).catch(() => {});
}

async function sync(accountId: string | null) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const registration: any = await navigator.serviceWorker.getRegistration();
  if (!registration?.pushManager) return;
  const subscription = await registration.pushManager.getSubscription();
  const owner = localStorage.getItem(PUSH_OWNER_KEY);

  if (!accountId || (owner && owner !== accountId)) {
    if (owner) localStorage.setItem(PUSH_RESTORE_KEY, owner);
    localStorage.removeItem(PUSH_OWNER_KEY);
    await release(registration, subscription);
  } else if (subscription) {
    if (owner === accountId) return;
    // Subscribed before owners were recorded: keep it only if the server agrees.
    const response = await post("/api/push/verify", { endpoint: subscription.endpoint });
    if (!response.ok) return;
    if ((await response.json()).owned) recordPushOwner(accountId);
    else await release(registration, subscription);
    return;
  }

  // The same account is back: switch its notifications on again, without asking.
  if (accountId && localStorage.getItem(PUSH_RESTORE_KEY) === accountId &&
      typeof Notification !== "undefined" && Notification.permission === "granted") {
    await enrollWebPush();
  }
}

let queue: Promise<void> = Promise.resolve();

export function syncDevicePush(accountId: string | null): Promise<void> {
  queue = queue.then(() => sync(accountId)).catch(error => {
    console.warn("[push] device sync failed:", error?.message);
  });
  return queue;
}
