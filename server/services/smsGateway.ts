/** The single place that talks to Twilio for verification texts and webhook signatures. */
import twilio from "twilio";

function credentials() {
  const sid = process.env.TWILIO_ACCOUNT_SID || process.env.TWILIO_SID;
  const token = process.env.TWILIO_AUTH_TOKEN || process.env.TWILIO_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER || process.env.TWILIO_PHONE_NUMBER || process.env.TWILIO_FROM;
  return { sid, token, from };
}

export function smsSendingAvailable(): boolean {
  const { sid, token, from } = credentials();
  return Boolean(sid && token && from);
}

export async function sendTextMessage(to: string, body: string): Promise<void> {
  const { sid, token, from } = credentials();
  if (!sid || !token || !from) throw new Error("SMS service is not configured");
  await twilio(sid, token).messages.create({ from, to, body });
}

export function webhookAuthToken(): string | undefined {
  return credentials().token;
}
