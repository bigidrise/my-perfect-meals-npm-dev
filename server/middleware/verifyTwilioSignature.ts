/**
 * Provider authentication for Twilio callbacks. Fails closed: without the auth
 * token nothing can be verified, so nothing is accepted.
 */
import type { NextFunction, Request, Response } from "express";
import twilio from "twilio";
import { webhookAuthToken } from "../services/smsGateway";

export function verifyTwilioSignature(req: Request, res: Response, next: NextFunction) {
  const token = webhookAuthToken();
  if (!token) return res.status(503).json({ error: "SMS webhooks are not configured" });

  const protocol = req.get("x-forwarded-proto")?.split(",")[0]?.trim() || req.protocol;
  // Twilio signs the exact address configured in its console.
  const url = `${protocol}://${req.get("host")}${req.originalUrl}`;
  const signature = req.get("x-twilio-signature") || "";
  if (!signature || !twilio.validateRequest(token, signature, url, req.body || {})) {
    return res.status(403).json({ error: "Invalid webhook signature", code: "TWILIO_SIGNATURE_INVALID" });
  }
  next();
}
