import { Router, type Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { bodyFatEntries } from "../db/schema/bodyComposition";
import { clientLinks } from "../db/schema/procare";
import { careTeamMember } from "../db/schema/careTeam";
import { studioMemberships, studios } from "../db/schema/studio";
import { eq, and, desc, gte, lt, lte, sql } from "drizzle-orm";
import { createBodyFatSchema, updateBodyFatSchema, CALCULATOR_ESTIMATE_METHOD } from "../../shared/bodyCompositionSchema";
import { requireAuth, type AuthenticatedRequest } from "../middleware/requireAuth";
import { assertSameOrg, handleOrgIsolationError } from "../lib/orgIsolation";

import { estimateBodyFatHybrid, type BodyFatEstimationInput } from "../../shared/bodyFatEstimation";

const router = Router();

/**
 * The /users/:userId routes are self-service endpoints. ProCare access, when
 * applicable, is deliberately handled through the separate /pro routes below.
 */
function requireSelfBodyCompositionUser(
  req: AuthenticatedRequest,
  res: Response,
): string | null {
  const authenticatedUserId = req.authUser?.id;
  if (!authenticatedUserId) {
    res.status(401).json({ error: "Authentication required" });
    return null;
  }

  if (req.params.userId !== authenticatedUserId) {
    res.status(403).json({ error: "Forbidden: body composition belongs to another user" });
    return null;
  }

  return authenticatedUserId;
}

async function authorizeBodyCompositionProfessional(
  req: AuthenticatedRequest,
  res: Response,
  clientId: string,
): Promise<string | null> {
  const professional = req.authUser;
  if (!professional?.id) {
    res.status(401).json({ error: "Authentication required" });
    return null;
  }
  if (professional.professionalRole !== "trainer" && professional.professionalRole !== "physician") {
    res.status(403).json({ error: "This body composition control is only available to trainers and physicians" });
    return null;
  }

  try {
    await assertSameOrg(professional.id, clientId);
  } catch (error) {
    if (handleOrgIsolationError(error, res)) return null;
    throw error;
  }

  const [careTeamRelationship] = await db
    .select({ id: careTeamMember.id })
    .from(careTeamMember)
    .where(and(
      eq(careTeamMember.userId, clientId),
      eq(careTeamMember.proUserId, professional.id),
      eq(careTeamMember.role, professional.professionalRole),
      eq(careTeamMember.status, "active"),
    ))
    .limit(1);
  if (careTeamRelationship) return professional.id;

  const [clientLink] = await db
    .select({ id: clientLinks.id })
    .from(clientLinks)
    .where(and(
      eq(clientLinks.clientUserId, clientId),
      eq(clientLinks.proUserId, professional.id),
      eq(clientLinks.active, true),
    ))
    .limit(1);
  if (clientLink) return professional.id;

  const [studioRelationship] = await db
    .select({ id: studioMemberships.id })
    .from(studioMemberships)
    .innerJoin(studios, eq(studios.id, studioMemberships.studioId))
    .where(and(
      eq(studios.ownerUserId, professional.id),
      eq(studioMemberships.clientUserId, clientId),
      eq(studioMemberships.status, "active"),
      eq(studioMemberships.isArchived, false),
    ))
    .limit(1);
  if (studioRelationship) return professional.id;

  res.status(403).json({ error: "No active professional relationship with this client" });
  return null;
}

/**
 * One authoritative body composition resolver.
 * Recorded measurements take precedence over calculator estimates.
 * Within each category, the newest valid measurement wins.
 * Goal-only placeholders are not measurements.
 */
async function resolveEffectiveBodyComposition(userId: string) {
  const [entry] = await db.select()
    .from(bodyFatEntries)
    .where(and(
      eq(bodyFatEntries.userId, userId),
      gte(bodyFatEntries.currentBodyFatPct, "1"),
      lte(bodyFatEntries.currentBodyFatPct, "70"),
    ))
    .orderBy(
      sql`CASE WHEN ${bodyFatEntries.scanMethod}::text = ${CALCULATOR_ESTIMATE_METHOD} THEN 1 ELSE 0 END`,
      desc(bodyFatEntries.recordedAt),
      desc(bodyFatEntries.id),
    )
    .limit(1);

  return entry || null;
}

/**
 * Goal ownership is separate from measurement precedence.
 * The most recently updated member record owns the current goal.
 */
async function getLatestMemberComposition(userId: string) {
  const [entry] = await db.select()
    .from(bodyFatEntries)
    .where(and(
      eq(bodyFatEntries.userId, userId),
      eq(bodyFatEntries.source, "client"),
    ))
    .orderBy(desc(bodyFatEntries.updatedAt), desc(bodyFatEntries.id))
    .limit(1);

  return entry || null;
}

async function resolveBodyCompositionSnapshot(userId: string) {
  const [measurement, memberRecord] = await Promise.all([
    resolveEffectiveBodyComposition(userId),
    getLatestMemberComposition(userId),
  ]);

  const goalBodyFatPct = memberRecord?.goalBodyFatPct ?? null;

  return {
    entry: measurement ? { ...measurement, goalBodyFatPct } : null,
    source: measurement?.source ?? null,
    goalBodyFatPct,
  };
}

// GET /api/users/:userId/body-composition/latest
router.get("/users/:userId/body-composition/latest", requireAuth, async (req, res) => {
  try {
    const userId = requireSelfBodyCompositionUser(req as AuthenticatedRequest, res);
    if (!userId) return;

    res.json(await resolveBodyCompositionSnapshot(userId));
  } catch (error) {
    console.error("Error fetching body composition:", error);
    res.status(500).json({ error: "Failed to fetch body composition" });
  }
});

// GET /api/users/:userId/body-composition/history
// Returns all body fat entries for the user
router.get("/users/:userId/body-composition/history", requireAuth, async (req, res) => {
  try {
    const userId = requireSelfBodyCompositionUser(req as AuthenticatedRequest, res);
    if (!userId) return;
    const { limit = "20" } = req.query;

    const entries = await db.select()
      .from(bodyFatEntries)
      .where(eq(bodyFatEntries.userId, userId))
      .orderBy(desc(bodyFatEntries.recordedAt))
      .limit(parseInt(limit as string));

    res.json({ items: entries });
  } catch (error) {
    console.error("Error fetching body composition history:", error);
    res.status(500).json({ error: "Failed to fetch history" });
  }
});

// POST /api/users/:userId/body-composition
// Record a member-entered measurement without overwriting history.
router.post("/users/:userId/body-composition", requireAuth, async (req, res) => {
  try {
    const userId = requireSelfBodyCompositionUser(req as AuthenticatedRequest, res);
    if (!userId) return;
    const data = createBodyFatSchema.parse(req.body);

    const memberRecord = data.goalBodyFatPct === undefined
      ? await getLatestMemberComposition(userId)
      : null;

    const goalBodyFatPct = data.goalBodyFatPct === undefined
      ? memberRecord?.goalBodyFatPct ?? null
      : data.goalBodyFatPct?.toString() ?? null;

    const [entry] = await db.insert(bodyFatEntries).values({
      userId,
      currentBodyFatPct: data.currentBodyFatPct.toString(),
      goalBodyFatPct,
      scanMethod: data.scanMethod,
      source: "client",
      createdById: userId,
      notes: data.notes || null,
      recordedAt: new Date(data.recordedAt),
    }).returning();

    res.json(entry);
  } catch (error) {
    console.error("Error creating body composition entry:", error);
    if (error instanceof z.ZodError) {
      res.status(400).json({ error: "Validation failed", details: error.errors });
    } else {
      res.status(400).json({ error: "Failed to create entry" });
    }
  }
});

// Save a server-calculated estimate without overwriting recorded measurements.
router.post("/users/:userId/body-composition/estimate", requireAuth, async (req, res) => {
  try {
    const userId = requireSelfBodyCompositionUser(req as AuthenticatedRequest, res);
    if (!userId) return;

    const input = z.object({
      weightKg: z.number().finite().positive(),
      heightCm: z.number().finite().positive(),
      waistCm: z.number().finite().positive(),
      age: z.number().finite().positive(),
      sex: z.enum(["male", "female"]),
    }).parse(req.body);

    const current = await resolveEffectiveBodyComposition(userId);

    if (current && current.scanMethod !== CALCULATOR_ESTIMATE_METHOD) {
      return res.json({
        status: "skipped_measurement",
        entry: current,
      });
    }

    const estimate = estimateBodyFatHybrid(input as BodyFatEstimationInput); // zod requires every field

    if (estimate === null || !Number.isFinite(estimate)) {
      return res.status(400).json({ error: "Unable to calculate body fat estimate" });
    }

    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

    const [existing] = await db.select()
      .from(bodyFatEntries)
      .where(and(
        eq(bodyFatEntries.userId, userId),
        eq(bodyFatEntries.source, "client"),
        eq(bodyFatEntries.scanMethod, CALCULATOR_ESTIMATE_METHOD),
        gte(bodyFatEntries.recordedAt, startOfDay),
        lt(bodyFatEntries.recordedAt, endOfDay),
      ))
      .orderBy(desc(bodyFatEntries.recordedAt))
      .limit(1);

    if (existing) {
      const [entry] = await db.update(bodyFatEntries)
        .set({
          currentBodyFatPct: estimate.toString(),
          recordedAt: now,
          updatedAt: now,
        })
        .where(and(
          eq(bodyFatEntries.id, existing.id),
          eq(bodyFatEntries.userId, userId),
          eq(bodyFatEntries.source, "client"),
          eq(bodyFatEntries.scanMethod, CALCULATOR_ESTIMATE_METHOD),
        ))
        .returning();

      return res.json({ status: "saved", entry });
    }

    const latestClient = await getLatestMemberComposition(userId);

    const [entry] = await db.insert(bodyFatEntries).values({
      userId,
      currentBodyFatPct: estimate.toString(),
      goalBodyFatPct: latestClient?.goalBodyFatPct ?? null,
      scanMethod: CALCULATOR_ESTIMATE_METHOD,
      source: "client",
      createdById: userId,
      recordedAt: now,
    }).returning();

    return res.json({ status: "saved", entry });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: "Invalid estimate inputs" });
    }

    console.error("Error saving calculator body fat estimate:", error);
    return res.status(500).json({ error: "Failed to save body fat estimate" });
  }
});

// PUT /api/users/:userId/body-composition/:entryId
// Update an existing body fat entry
router.put("/users/:userId/body-composition/:entryId", requireAuth, async (req, res) => {
  try {
    const userId = requireSelfBodyCompositionUser(req as AuthenticatedRequest, res);
    if (!userId) return;
    const { entryId } = req.params;
    const data = updateBodyFatSchema.parse(req.body);

    const updateData: any = { updatedAt: new Date() };
    if (data.currentBodyFatPct !== undefined) {
      updateData.currentBodyFatPct = data.currentBodyFatPct.toString();
    }
    if (data.goalBodyFatPct !== undefined) {
      updateData.goalBodyFatPct = data.goalBodyFatPct?.toString() ?? null;
    }
    if (data.scanMethod !== undefined) {
      updateData.scanMethod = data.scanMethod;
    }
    if (data.notes !== undefined) {
      updateData.notes = data.notes;
    }
    if (data.recordedAt !== undefined) {
      updateData.recordedAt = new Date(data.recordedAt);
    }

    const [entry] = await db.update(bodyFatEntries)
      .set(updateData)
      .where(and(
        eq(bodyFatEntries.id, parseInt(entryId)),
        eq(bodyFatEntries.userId, userId)
      ))
      .returning();

    if (!entry) {
      return res.status(404).json({ error: "Entry not found" });
    }

    res.json(entry);
  } catch (error) {
    console.error("Error updating body composition entry:", error);
    res.status(400).json({ error: "Failed to update entry" });
  }
});

// DELETE /api/users/:userId/body-composition/:entryId
// Delete a body fat entry
router.delete("/users/:userId/body-composition/:entryId", requireAuth, async (req, res) => {
  try {
    const userId = requireSelfBodyCompositionUser(req as AuthenticatedRequest, res);
    if (!userId) return;
    const { entryId } = req.params;

    const [deleted] = await db.delete(bodyFatEntries)
      .where(and(
        eq(bodyFatEntries.id, parseInt(entryId)),
        eq(bodyFatEntries.userId, userId)
      ))
      .returning();

    if (!deleted) {
      return res.status(404).json({ error: "Entry not found" });
    }

    res.json({ ok: true });
  } catch (error) {
    console.error("Error deleting body composition entry:", error);
    res.status(500).json({ error: "Failed to delete entry" });
  }
});

// PATCH /api/users/:userId/body-composition/goal
// Update only the goalBodyFatPct on the latest client entry (or create a minimal entry)
router.patch("/users/:userId/body-composition/goal", requireAuth, async (req, res) => {
  try {
    const userId = requireSelfBodyCompositionUser(req as AuthenticatedRequest, res);
    if (!userId) return;
    const schema = z.object({ goalBodyFatPct: z.number().min(3).max(60) });
    const { goalBodyFatPct } = schema.parse(req.body);

    const latestClient = await getLatestMemberComposition(userId);

    if (latestClient) {
      const [updated] = await db.update(bodyFatEntries)
        .set({ goalBodyFatPct: goalBodyFatPct.toString(), updatedAt: new Date() })
        .where(and(
          eq(bodyFatEntries.id, latestClient.id),
          eq(bodyFatEntries.userId, userId),
        ))
        .returning();
      return res.json({ entry: updated });
    }

    const [created] = await db.insert(bodyFatEntries).values({
      userId,
      currentBodyFatPct: "0",
      goalBodyFatPct: goalBodyFatPct.toString(),
      scanMethod: "Other",
      source: "client",
      recordedAt: new Date(),
    }).returning();
    res.json({ entry: created });
  } catch (error) {
    console.error("Error updating body fat goal:", error);
    res.status(400).json({ error: "Failed to update goal" });
  }
});

// ProCare routes - for trainers/physicians to manage client body composition

// GET /api/pro/clients/:clientId/body-composition
// Get client's latest body fat (for trainer/physician dashboard)
router.get("/pro/clients/:clientId/body-composition", requireAuth, async (req, res) => {
  try {
    const { clientId } = req.params;
    const professionalId = await authorizeBodyCompositionProfessional(
      req as AuthenticatedRequest,
      res,
      clientId,
    );
    if (!professionalId) return;

    res.json(await resolveBodyCompositionSnapshot(clientId));
  } catch (error) {
    console.error("Error fetching client body composition:", error);
    res.status(500).json({ error: "Failed to fetch client data" });
  }
});

// Professional body composition access is read-only.
// Members manage their own measurements and goals.
router.post("/pro/clients/:clientId/body-composition", requireAuth, (_req, res) => {
  return res.status(403).json({
    error: "Body composition is read-only for professionals.",
    code: "BODY_COMPOSITION_READ_ONLY",
  });
});

export default router;
