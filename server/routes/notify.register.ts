import { Router } from "express";
import { requireAuth, AuthenticatedRequest } from "../middleware/requireAuth";
import { claimPushSubscription, isPushSubscription } from "../services/pushSubscriptions";

const router = Router();

// Register push subscription for a user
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

export default router;