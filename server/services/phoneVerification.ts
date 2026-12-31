/**
 * Phone ownership and SMS consent. A number is stored on the account only after
 * its owner returns the texted code. Verification is not consent: opting in is a
 * separate, explicit action.
 *
 * Pending codes live in memory (no schema change). A restart, or a second server
 * instance, rejects the code and the member requests a new one.
 */
import crypto from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { parsePhoneNumber } from "libphonenumber-js";
import { users } from "../../shared/schema";
import { db } from "../db";
import { userSmsSettings } from "../db/schema/sms";
import { sendTextMessage, smsSendingAvailable } from "./smsGateway";

export const CODE_LIFETIME_MS = 10 * 60 * 1000;
export const MAX_CODE_ATTEMPTS = 5;
const RESEND_WAIT_MS = 60 * 1000;
const SEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 5;

type Pending = { phone: string; code: string; expiresAt: number; attempts: number };
const pending = new Map<string, Pending>();
const sends = new Map<string, number[]>();

export class PhoneError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function resetPhoneVerificationState() {
  pending.clear();
  sends.clear();
}

export function toE164(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  let parsed;
  try { parsed = value ? parsePhoneNumber(value, "US") : undefined; } catch { parsed = undefined; }
  if (!parsed?.isValid()) throw new PhoneError(400, "Invalid phone number");
  return parsed.number;
}

/** Limits codes per account and per destination number. */
function reserveSend(keys: string[], now: number) {
  const recent = keys.map(key => (sends.get(key) ?? []).filter(at => now - at < SEND_WINDOW_MS));
  if (recent.some(list => list.length >= MAX_SENDS_PER_WINDOW || now - (list.at(-1) ?? -Infinity) < RESEND_WAIT_MS)) {
    throw new PhoneError(429, "Please wait before requesting another code");
  }
  keys.forEach((key, i) => sends.set(key, [...recent[i], now]));
}

export async function startVerification(userId: string, rawPhone: unknown, now = Date.now()) {
  if (!smsSendingAvailable()) throw new PhoneError(503, "SMS service not available");
  const phone = toE164(rawPhone);
  reserveSend([`user:${userId}`, `phone:${phone}`], now);
  const code = String(crypto.randomInt(100000, 1000000));
  pending.set(userId, { phone, code, expiresAt: now + CODE_LIFETIME_MS, attempts: 0 });
  await sendTextMessage(phone, `Your My Perfect Meals code is ${code}. Reply STOP to opt out.`);
}

export async function confirmVerification(userId: string, rawCode: unknown, now = Date.now()) {
  const entry = pending.get(userId);
  const invalid = new PhoneError(400, "Invalid or expired verification code");
  if (!entry || now > entry.expiresAt) {
    pending.delete(userId);
    throw invalid;
  }
  entry.attempts++;
  if (entry.attempts >= MAX_CODE_ATTEMPTS) pending.delete(userId);
  const supplied = Buffer.from(typeof rawCode === "string" ? rawCode.trim() : "");
  const expected = Buffer.from(entry.code);
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) throw invalid;
  pending.delete(userId);

  const [user] = await db.select({ phone: users.phone }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new PhoneError(404, "User not found");
  const numberChanged = user.phone !== entry.phone;
  await db.update(users).set({
    phone: entry.phone,
    phoneVerified: true,
    // Consent given for an earlier number does not carry over to a new one.
    ...(numberChanged ? { smsOptIn: false } : {}),
  }).where(eq(users.id, userId));
  await db.update(userSmsSettings).set({ consent: false })
    .where(and(eq(userSmsSettings.userId, userId), ne(userSmsSettings.phoneE164, entry.phone)));
}

export async function phoneState(userId: string) {
  const [user] = await db
    .select({ phone: users.phone, phoneVerified: users.phoneVerified, smsOptIn: users.smsOptIn })
    .from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new PhoneError(404, "User not found");
  return { phoneE164: user.phone ?? null, phoneVerified: !!user.phoneVerified, smsConsent: !!user.smsOptIn };
}

export async function isVerifiedNumber(userId: string, phone: string) {
  const state = await phoneState(userId);
  return state.phoneVerified && state.phoneE164 === phone;
}

/** Consent must be an explicit true or false; opting in needs a verified number. */
export async function setSmsConsent(userId: string, consent: unknown) {
  if (typeof consent !== "boolean") throw new PhoneError(400, "consent must be true or false");
  const [user] = await db
    .select({ phone: users.phone, phoneVerified: users.phoneVerified, channels: users.notificationChannels })
    .from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new PhoneError(404, "User not found");
  if (consent && !(user.phoneVerified && user.phone)) throw new PhoneError(400, "Verify your phone number first");

  const channels = new Set(user.channels ?? []);
  if (consent) channels.add("sms"); else channels.delete("sms");
  await db.update(users).set({
    smsOptIn: consent,
    notificationChannels: Array.from(channels),
    notificationsEnabled: channels.size > 0,
  }).where(eq(users.id, userId));
  if (!consent) await db.update(userSmsSettings).set({ consent: false }).where(eq(userSmsSettings.userId, userId));
}

const STOP_WORDS = new Set(["STOP", "STOPALL", "STOP ALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"]);
const START_WORDS = new Set(["START", "UNSTOP"]);

/** Call only for a signature-verified provider message. */
export async function applyInboundKeyword(from: string, body: string): Promise<"stopped" | "started" | "none"> {
  const word = body.trim().toUpperCase();
  if (!from) return "none";
  if (STOP_WORDS.has(word)) {
    await db.update(users).set({ smsOptIn: false }).where(eq(users.phone, from));
    await db.update(userSmsSettings).set({ consent: false }).where(eq(userSmsSettings.phoneE164, from));
    return "stopped";
  }
  if (START_WORDS.has(word)) {
    const owners = await db.update(users).set({ smsOptIn: true })
      .where(and(eq(users.phone, from), eq(users.phoneVerified, true)))
      .returning({ id: users.id });
    for (const { id } of owners) {
      await db.update(userSmsSettings).set({ consent: true })
        .where(and(eq(userSmsSettings.userId, id), eq(userSmsSettings.phoneE164, from)));
    }
    return "started";
  }
  return "none";
}
