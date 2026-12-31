import { Router } from "express";
import { requireAuth, AuthenticatedRequest } from "../middleware/requireAuth";
import { claimPushSubscription, isPushSubscription } from "../services/pushSubscriptions";
import { verifyTwilioSignature } from "../middleware/verifyTwilioSignature";
import { applyInboundKeyword, confirmVerification, startVerification } from "../services/phoneVerification";
import { sendPhoneError } from "./phone";

const router = Router();

/** Web Push token register */
router.post("/notify/register-push", requireAuth, async (req, res) => {
  try {
    const { subscription } = req.body;
    if (!isPushSubscription(subscription)) {
      return res.status(400).json({ error: "A valid subscription is required" });
    }
    // The account comes from the session. A userId in the body is ignored.
    await claimPushSubscription((req as AuthenticatedRequest).authUser.id, subscription);
    res.json({ ok: true, success: true });
  } catch (error: any) {
    console.error("Error registering push subscription:", error.message);
    res.status(500).json({ error: "Failed to register push subscription" });
  }
});

/** SMS verify start */
router.post("/notify/sms/start", requireAuth, async (req, res) => {
  try {
    await startVerification((req as AuthenticatedRequest).authUser.id, req.body?.phone);
    res.json({ ok: true });
  } catch (error) { sendPhoneError(res, error); }
});

/** SMS verify complete. Verifying a number does not opt it in to messages. */
router.post("/notify/sms/verify", requireAuth, async (req, res) => {
  try {
    await confirmVerification((req as AuthenticatedRequest).authUser.id, req.body?.code);
    res.json({ ok: true });
  } catch (error) { sendPhoneError(res, error); }
});

/** Twilio inbound webhook: STOP/START */
router.post("/notify/sms/inbound", verifyTwilioSignature, async (req, res) => {
  try {
    await applyInboundKeyword(String(req.body?.From || "").trim(), String(req.body?.Body || ""));
    res.type("text/xml").send("<Response></Response>");
  } catch (error: any) {
    console.error("Error handling inbound SMS:", error?.message);
    res.status(500).type("text/xml").send("<Response></Response>");
  }
});

export default router;
