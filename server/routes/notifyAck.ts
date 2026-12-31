import { Router } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middleware/requireAuth";
import { db } from "../db";
import { notificationJobs, adherenceEvents } from "../../shared/schema";
import { and, eq } from "drizzle-orm";
import { enqueueNotifyJob } from "../queue/notifyQueue";

const router = Router();

router.post("/notify/ack", requireAuth, async (req, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const { jobId, action } = req.body;
    if (typeof jobId !== "string" || !["ate", "snooze", "skip"].includes(action)) {
      return res.status(400).json({ error: "jobId and a valid action are required" });
    }
    // Someone else's job is indistinguishable from a missing one.
    const [j] = await db.select().from(notificationJobs)
      .where(and(eq(notificationJobs.id, jobId), eq(notificationJobs.userId, userId)));
    if (!j) return res.status(404).json({ error: "Job not found" });

    if (action === "snooze") {
      const fireAtUTC = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      await enqueueNotifyJob({ userId, slot: j.slot, channel: j.channel as any, fireAtUTC });
      await db.update(notificationJobs).set({ status: "snoozed" }).where(eq(notificationJobs.id, jobId));
    } else {
      await db.update(notificationJobs).set({ 
        status: action === "ate" ? "ack" : "skipped" 
      }).where(eq(notificationJobs.id, jobId));
    }

    await db.insert(adherenceEvents).values({ 
      userId, 
      slot: j.slot, 
      action 
    });
    
    res.json({ ok: true });
  } catch (error) {
    console.error("Error acknowledging notification:", error);
    res.status(500).json({ error: "Failed to acknowledge notification" });
  }
});

export default router;