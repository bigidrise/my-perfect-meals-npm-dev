/**
 * OpenAI answers "no credits left" with HTTP 429, which its SDK retries like a
 * passing rate limit. Retrying cannot succeed, so this marks that one answer as
 * final for every client in the server. Ordinary rate limits keep retrying.
 */
import OpenAI from "openai";

const EXHAUSTED = /insufficient_quota|billing_hard_limit_reached|no credits remaining/i;
let exhaustedCount = 0;

/** Grows each time the provider refuses a request for lack of credits. */
export const aiQuotaFailureCount = () => exhaustedCount;

export function isAiQuotaError(error: unknown): boolean {
  const e = error as { status?: number; code?: string; type?: string; message?: string } | null;
  return !!e && e.status === 429 && EXHAUSTED.test(`${e.code ?? ""} ${e.type ?? ""} ${e.message ?? ""}`);
}

export function installOpenAIQuotaGuard(Client: any = OpenAI): void {
  let proto = Client.prototype;
  while (proto && !Object.prototype.hasOwnProperty.call(proto, "fetchWithTimeout")) proto = Object.getPrototypeOf(proto);
  if (!proto) {
    console.error("[OPENAI QUOTA] guard not installed: SDK request method not found");
    return;
  }
  if (proto.__mpmQuotaGuard) return;
  const original = proto.fetchWithTimeout;
  proto.fetchWithTimeout = async function (...args: any[]) {
    const response = await original.apply(this, args);
    if (response.status !== 429) return response;
    const body = await response.text();
    const headers: Record<string, string> = {};
    response.headers.forEach((value: string, key: string) => { headers[key] = value; });
    if (EXHAUSTED.test(body)) {
      headers["x-should-retry"] = "false";
      exhaustedCount++;
      console.error("[OPENAI QUOTA] insufficient credits: request not retried. Check the OpenAI account billing.");
    }
    return new (response.constructor as any)(body, { status: response.status, headers });
  };
  proto.__mpmQuotaGuard = true;
}

installOpenAIQuotaGuard();
