import { Router } from "express";
import { verifyTwilioSignature } from "../middleware/verifyTwilioSignature";
import { applyInboundKeyword } from "../services/phoneVerification";

const router = Router();

router.post("/twilio/inbound-sms", verifyTwilioSignature, async (req, res) => {
  try {
    const from = String(req.body?.From || "").trim();
    const body = String(req.body?.Body || "");
    const action = await applyInboundKeyword(from, body);
    const reply =
      action === "stopped" ? "You have been unsubscribed from SMS reminders. Reply START to re-subscribe." :
      action === "started" ? "You've been re-subscribed. You will receive meal reminders." :
      body.trim().toUpperCase() === "HELP" ? "My Perfect Meals: Reply STOP to unsubscribe. Standard msg/data rates may apply." : "";
    res.type("text/xml").send(reply ? `<Response><Message>${reply}</Message></Response>` : "<Response/>");
  } catch (error: any) {
    console.error("Failed to process inbound SMS:", error?.message);
    res.status(500).type("text/xml").send("<Response/>");
  }
});

export default router;
