/** @jest-environment jsdom */
const mockEnroll = jest.fn().mockResolvedValue({ success: true });
jest.mock("@/services/mealReminderService", () => ({ enrollWebPush: () => mockEnroll() }));
jest.mock("@/lib/auth", () => ({ getAuthHeaders: () => ({}) }));
jest.mock("@/lib/resolveApiBase", () => ({ apiUrl: (path: string) => path }));

import { syncDevicePush } from "@/lib/devicePush";
import { PUSH_OWNER_KEY, forgetPushDevice, recordPushOwner } from "@/lib/devicePushOwner";

const endpoint = "https://push.invalid/device";
let subscribed: boolean;
let owned: boolean;
let offline: boolean;
const unsubscribe = jest.fn(async () => { subscribed = false; return true; });
const close = jest.fn();
const network = jest.fn(async (path: string, _init?: RequestInit) => {
  if (offline) throw new Error("offline");
  return { ok: true, json: async () => (path === "/api/push/verify" ? { owned } : {}) };
});
const released = () => network.mock.calls.filter(([path]) => path === "/api/push/release");

beforeEach(() => {
  localStorage.clear();
  subscribed = true; owned = true; offline = false;
  global.fetch = network as any;
  (global as any).Notification = { permission: "granted" };
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {
    getRegistration: async () => ({
      getNotifications: async () => [{ close }],
      pushManager: { getSubscription: async () => subscribed ? { endpoint, unsubscribe } : null },
    }),
  } });
});

it.each([["logout or expired session", null], ["another account signs in", "b"]])("releases the device on %s", async (_name, next) => {
  recordPushOwner("a");
  await syncDevicePush(next);
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(JSON.parse(released()[0][1]!.body as string)).toEqual({ endpoint });
  expect(close).toHaveBeenCalled();
  expect(localStorage.getItem(PUSH_OWNER_KEY)).toBeNull();
  expect(mockEnroll).not.toHaveBeenCalled();
});

it("still ends the browser subscription when the server cannot be reached", async () => {
  recordPushOwner("a"); offline = true;
  await syncDevicePush(null);
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

it("leaves the owner's own device alone", async () => {
  recordPushOwner("a");
  await syncDevicePush("a");
  expect(unsubscribe).not.toHaveBeenCalled();
});

it("restores notifications only for the account that had them", async () => {
  recordPushOwner("a");
  await syncDevicePush(null);
  await syncDevicePush("b");
  expect(mockEnroll).not.toHaveBeenCalled();
  await syncDevicePush("a");
  expect(mockEnroll).toHaveBeenCalledTimes(1);
});

it("does not restore after the member turned notifications off", async () => {
  recordPushOwner("a");
  forgetPushDevice(); subscribed = false;
  await syncDevicePush(null);
  await syncDevicePush("a");
  expect(mockEnroll).not.toHaveBeenCalled();
});

it.each([[true, 0, "a"], [false, 1, null]])("checks an unrecorded subscription with the server, owned=%s", async (isOwner, ended, owner) => {
  owned = isOwner;
  await syncDevicePush("a");
  expect(unsubscribe).toHaveBeenCalledTimes(ended);
  expect(localStorage.getItem(PUSH_OWNER_KEY)).toBe(owner);
});
