import { db } from "../db";
import { studios, studioBilling, studioMemberships } from "../db/schema/studio";
import { users } from "@shared/schema";
import { eq, sql } from "drizzle-orm";
import { logClientActivity } from "./activityLog";
import { developmentStripeIsolated } from "./developmentStripeIsolation";
import {
  assertProfessionalClientCapacityInTx,
  ClientCapacityError,
} from "./professionalClientCapacity";

export interface EnsuredStudio {
  studioId: string;
  studioName: string;
  studioType: string;
  created: boolean;
}

export async function ensureStudioForTrainer(trainerUserId: string): Promise<EnsuredStudio | null> {
  try {
    const [existingStudio] = await db
      .select()
      .from(studios)
      .where(eq(studios.ownerUserId, trainerUserId));

    const [trainer] = await db
      .select()
      .from(users)
      .where(eq(users.id, trainerUserId));

    if (!trainer) return null;

    const isPhysician = trainer.professionalRole === "physician";
    const studioType = existingStudio?.type ?? (isPhysician ? "clinic" : "studio");
    const studioName = isPhysician
      ? `${trainer.firstName || trainer.username || "Dr."}'s Clinic`
      : `${trainer.firstName || trainer.username || "Coach"}'s Studio`;

    let newStudio = null;
    if (!existingStudio) {
      [newStudio] = await db
        .insert(studios)
        .values({
          ownerUserId: trainerUserId,
          name: studioName,
          type: studioType,
          contactEmail: trainer.email,
          status: "active",
        })
        .onConflictDoNothing()
        .returning();
    }

    // owner_user_id is unique. A second simultaneous request can win the
    // insert race; re-read the canonical row instead of treating that as a
    // provisioning failure.
    const studio = existingStudio ?? newStudio ?? (await db
      .select()
      .from(studios)
      .where(eq(studios.ownerUserId, trainerUserId))
      .then(([row]) => row));

    if (!studio) return null;

    // Ensure historical Studios recover their required internal billing row.
    // This creates no external payment or Stripe subscription. The Development
    // billing safeguard rejects the statement itself, so Development skips it
    // instead of failing Studio setup; a published runtime recovers the row.
    if (!developmentStripeIsolated()) {
      await db.insert(studioBilling).values({
        studioId: studio.id,
        planCode: studio.type === "clinic" ? "clinic_69" : "studio_59",
        status: "trialing",
      }).onConflictDoNothing();
    }

    if (newStudio) {
      console.log(`🏗️ [StudioBridge] Auto-created ${studioType}`);
    }

    return {
      studioId: studio.id,
      studioName: studio.name,
      studioType: studio.type,
      created: !!newStudio,
    };
  } catch (error) {
    console.error("❌ [StudioBridge] Error ensuring studio for trainer:", error);
    return null;
  }
}

export async function ensureStudioMembership(
  studioId: string,
  clientUserId: string,
  workspace: string = "trainer"
): Promise<string | null> {
  try {
    return await db.transaction(async (tx) => {
      // Deadlock-free lock order: client lock first, then target capacity lock.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"procare-client:" + clientUserId}))`);

      const [targetStudio] = await tx
        .select({ id: studios.id, ownerUserId: studios.ownerUserId, type: studios.type })
        .from(studios)
        .where(eq(studios.id, studioId))
        .limit(1);

      const [existing] = await tx
        .select()
        .from(studioMemberships)
        .where(eq(studioMemberships.clientUserId, clientUserId));

      const alreadyActiveInTarget = Boolean(
        existing &&
        existing.studioId === studioId &&
        existing.status === "active" &&
        !existing.isArchived,
      );

      if (!alreadyActiveInTarget && targetStudio) {
        await assertProfessionalClientCapacityInTx({
          tx,
          studioId: targetStudio.id,
          studioType: targetStudio.type,
          proUserId: targetStudio.ownerUserId,
          clientUserId,
        });
      }

      // Ended relationships return only through an accepted Care Team invitation.
      if (existing && (existing.isArchived || existing.status === "revoked")) return null;

      if (existing) {
        if (existing.studioId === studioId) {
          if (existing.workspace !== workspace || existing.status !== "active" || existing.isArchived) {
            await tx
              .update(studioMemberships)
              .set({ workspace, status: "active", isArchived: false, updatedAt: new Date() })
              .where(eq(studioMemberships.clientUserId, clientUserId));
            console.log(`🔄 [StudioBridge] Updated membership workspace="${workspace}" for client ${clientUserId}`);
          }
          return existing.id;
        }

        const [updated] = await tx
          .update(studioMemberships)
          .set({ studioId, workspace, status: "active", isArchived: false, updatedAt: new Date() })
          .where(eq(studioMemberships.clientUserId, clientUserId))
          .returning();
        console.log(`🔄 [StudioBridge] Moved client ${clientUserId} from studio ${existing.studioId} to ${studioId} with workspace "${workspace}"`);
        return updated?.id ?? null;
      }

      const [membership] = await tx
        .insert(studioMemberships)
        .values({
          studioId,
          clientUserId,
          status: "active",
          workspace,
          joinedAt: new Date(),
        })
        .returning();

      return membership.id;
    });
  } catch (error) {
    if (error instanceof ClientCapacityError) {
      throw error;
    }
    console.error("❌ [StudioBridge] Error ensuring studio membership:", error);
    return null;
  }
}

export async function bridgeToStudio(
  trainerUserId: string,
  clientUserId: string,
  source: string
): Promise<{ studioId: string; studioName: string; membershipId: string } | null> {
  try {
    const studioInfo = await ensureStudioForTrainer(trainerUserId);
    if (!studioInfo) {
      console.error(`❌ [StudioBridge] Could not create/find studio for trainer ${trainerUserId}`);
      return null;
    }

    const workspace = studioInfo.studioType === "clinic" ? "clinician" : "trainer";

    const membershipId = await ensureStudioMembership(studioInfo.studioId, clientUserId, workspace);
    if (!membershipId) {
      console.error(`❌ [StudioBridge] Could not create membership for client ${clientUserId}`);
      return null;
    }

    await logClientActivity(
      studioInfo.studioId,
      clientUserId,
      clientUserId,
      "invite_accepted",
      "membership",
      membershipId,
      { source, studioName: studioInfo.studioName }
    );

    console.log(`✅ [StudioBridge] Client ${clientUserId} bridged to studio "${studioInfo.studioName}" workspace="${workspace}" (source: ${source})`);

    return {
      studioId: studioInfo.studioId,
      studioName: studioInfo.studioName,
      membershipId,
    };
  } catch (error) {
    if (error instanceof ClientCapacityError) {
      throw error;
    }
    console.error("❌ [StudioBridge] Error bridging to studio:", error);
    return null;
  }
}
