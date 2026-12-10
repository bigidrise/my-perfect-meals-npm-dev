import { resolveEffectiveClinicalProtocolStatus } from "../services/healthProtocols/effectiveClinicalProtocolStatus";
import { Router } from "express";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { studioMemberships, studios } from "../db/schema/studio";
import { requireAuth, type AuthenticatedRequest } from "../middleware/requireAuth";
import { isSameOrg } from "../lib/orgIsolation";

/** Status-only access is intentionally distinct from permission to read lab values. */
export async function canReadClinicalProtocolIndicators(actor: string, subject: string): Promise<boolean> {
  if (actor === subject) return true;
  if (!await isSameOrg(actor, subject)) return false;
  const [relationship] = await db.select({ id: studioMemberships.id }).from(studioMemberships)
    .innerJoin(studios, eq(studios.id, studioMemberships.studioId))
    .where(and(eq(studios.ownerUserId, actor), eq(studios.status, "active"),
      eq(studioMemberships.clientUserId, subject), eq(studioMemberships.status, "active"),
      eq(studioMemberships.isArchived, false))).limit(1);
  return !!relationship;
}

export default function effectiveClinicalProtocolsRouter() {
  const router = Router();
  router.get("/:subjectId", requireAuth, async (req, res) => {
    const actor = (req as AuthenticatedRequest).authUser.id;
    const subject = req.params.subjectId;
    try {
      if (!await canReadClinicalProtocolIndicators(actor, subject)) {
        return res.status(403).json({ error: "No active relationship permits viewing these indicators." });
      }
      const protocols = await resolveEffectiveClinicalProtocolStatus(subject);
      if (!protocols) return res.status(404).json({ error: "Profile unavailable." });
      res.setHeader("Cache-Control", "private, no-store");
      // Do not include lab values, provider notes, diagnosis details or recommendation signals.
      return res.json({ subjectUserId: subject, protocols, specialtyConditions: protocols });
    } catch {
      return res.status(503).json({ error: "Clinical protocol status could not be verified." });
    }
  });
  return router;
}
