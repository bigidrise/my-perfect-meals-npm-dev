import crypto from "crypto";
import {
  extractJourneyIdFromEmail,
  isDevTestHarnessEnabled,
  isDisposableDevTestEmail,
} from "./devTestGuard";

export type DevEmailWorkflow =
  | "registration_trial"
  | "academy"
  | "affiliate"
  | "organization"
  | "procare_studio"
  | "client_invitation"
  | "password_reset"
  | "support_other";

export interface DevCapturedEmailLink {
  href: string;
  label: string;
}

export interface DevCapturedEmail {
  id: string;
  to: string[];
  from: string;
  subject: string;
  html: string;
  text: string;
  language: "en" | "es";
  workflow: DevEmailWorkflow;
  links: DevCapturedEmailLink[];
  journeyId: string | null;
  capturedAt: string;
}

const MAX_CAPTURED_EMAILS = 500;
const capturedEmails: DevCapturedEmail[] = [];
let captureAllDevEmails = false;

export function isDevEmailCaptureAllEnabled(): boolean {
  if (!isDevTestHarnessEnabled()) return false;
  return captureAllDevEmails;
}

export function setDevEmailCaptureAllEnabled(enabled: boolean): boolean {
  if (!isDevTestHarnessEnabled()) {
    captureAllDevEmails = false;
    return false;
  }
  captureAllDevEmails = Boolean(enabled);
  return captureAllDevEmails;
}

function normalizeRecipients(to: string | string[] | undefined): string[] {
  if (!to) return [];
  const raw = Array.isArray(to) ? to : [to];
  return raw.map((item) => String(item ?? "").trim()).filter(Boolean);
}

export function shouldCaptureDevEmail(to: string | string[] | undefined): boolean {
  if (!isDevTestHarnessEnabled()) return false;
  const recipients = normalizeRecipients(to);
  if (recipients.some((addr) => isDisposableDevTestEmail(addr))) return true;
  return captureAllDevEmails;
}

function extractLinksFromHtml(html: string): DevCapturedEmailLink[] {
  const links: DevCapturedEmailLink[] = [];
  const seen = new Set<string>();
  const anchorRegex = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(html)) !== null) {
    const href = match[1]?.trim() ?? "";
    if (!href || seen.has(href)) continue;
    seen.add(href);
    const label = (match[2] ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim() || href;
    links.push({ href, label });
  }
  return links;
}

function detectLanguage(subject: string, html: string): "en" | "es" {
  const sample = `${subject} ${html.replace(/<[^>]+>/g, " ")}`.toLowerCase();
  const spanishMarkers = [
    "¡hola",
    "bienvenid",
    "tu prueba",
    "academia",
    "certificaci",
    "invitaci",
    "organización",
    "afiliad",
    "contraseña",
    "haz clic",
    "comenzar",
    "aceptar invitaci",
    "iniciar sesión",
  ];
  const hits = spanishMarkers.filter((marker) => sample.includes(marker)).length;
  return hits >= 2 ? "es" : "en";
}

function inferWorkflow(subject: string, html: string): DevEmailWorkflow {
  const combined = `${subject} ${html.slice(0, 1000)}`.toLowerCase();
  if (/reset.*password|restablec.*contraseña|password reset/.test(combined)) return "password_reset";
  if (/rewardful|affiliate|afiliad|referral|creator/.test(combined)) return "affiliate";
  if (/academy|academia|certific|specialist|especialista|platform mastery/.test(combined)) return "academy";
  if (/organization|organización|business pilot|workspace|business suite|seat/.test(combined)) return "organization";
  if (/procare|physician|trainer|clinic|studio|clínica/.test(combined)) return "procare_studio";
  if (/invite|invitación|care team|coach.*invited|join.*studio/.test(combined)) return "client_invitation";
  if (/trial|welcome|bienvenid|started|comenzado|verify.*email/.test(combined)) return "registration_trial";
  return "support_other";
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export interface DevEmailSendPayload {
  from?: string;
  to: string | string[];
  subject?: string;
  html?: string;
  text?: string;
}

/**
 * Intercepts an outgoing email in Development for disposable test accounts (or when capture-all is active).
 * Returns a Resend-compatible `{ data: { id }, error: null }` object when captured,
 * or `null` when the email should proceed to real Resend delivery.
 */
export function tryCaptureDevEmail(
  payload: DevEmailSendPayload,
): { data: { id: string }; error: null } | null {
  if (!shouldCaptureDevEmail(payload.to)) return null;

  const recipients = normalizeRecipients(payload.to);
  const subject = String(payload.subject ?? "(no subject)");
  const html = String(payload.html ?? "");
  const text = String(payload.text ?? htmlToPlainText(html));
  const journeyId =
    recipients.map((addr) => extractJourneyIdFromEmail(addr)).find((id) => Boolean(id)) ?? null;

  const id = `dev-email-${crypto.randomUUID()}`;
  const entry: DevCapturedEmail = {
    id,
    to: recipients,
    from: String(payload.from ?? "My Perfect Meals <noreply@mail.myperfectmeals.com>"),
    subject,
    html,
    text,
    language: detectLanguage(subject, html),
    workflow: inferWorkflow(subject, html),
    links: extractLinksFromHtml(html),
    journeyId,
    capturedAt: new Date().toISOString(),
  };

  capturedEmails.unshift(entry);
  if (capturedEmails.length > MAX_CAPTURED_EMAILS) {
    capturedEmails.length = MAX_CAPTURED_EMAILS;
  }

  console.log(
    `[DevEmailInbox] Captured email (${entry.workflow}, ${entry.language}) to=${recipients.join(",")} subject="${subject}"`,
  );

  return { data: { id }, error: null };
}

export function listDevEmails(filters?: {
  journeyId?: string | null;
  language?: "en" | "es" | "all";
  workflow?: DevEmailWorkflow | "all";
  recipient?: string;
}): DevCapturedEmail[] {
  if (!isDevTestHarnessEnabled()) return [];
  return capturedEmails.filter((email) => {
    if (filters?.journeyId && email.journeyId !== filters.journeyId) return false;
    if (filters?.language && filters.language !== "all" && email.language !== filters.language) {
      return false;
    }
    if (filters?.workflow && filters.workflow !== "all" && email.workflow !== filters.workflow) {
      return false;
    }
    if (filters?.recipient) {
      const needle = filters.recipient.trim().toLowerCase();
      if (!email.to.some((addr) => addr.toLowerCase().includes(needle))) return false;
    }
    return true;
  });
}

export function getDevEmailById(id: string): DevCapturedEmail | null {
  if (!isDevTestHarnessEnabled()) return null;
  return capturedEmails.find((item) => item.id === id) ?? null;
}

export function clearDevEmails(journeyId?: string | null): number {
  if (!isDevTestHarnessEnabled()) return 0;
  if (!journeyId) {
    const count = capturedEmails.length;
    capturedEmails.length = 0;
    return count;
  }
  const before = capturedEmails.length;
  for (let i = capturedEmails.length - 1; i >= 0; i--) {
    if (capturedEmails[i].journeyId === journeyId) {
      capturedEmails.splice(i, 1);
    }
  }
  return before - capturedEmails.length;
}
