import { db } from "../db";
import { studios, studioMemberships } from "../db/schema/studio";
import { clientLinks } from "../db/schema/procare";
import { careTeamMember } from "../db/schema/careTeam";
import { users } from "@shared/schema";
import { eq, and, ne, or, sql } from "drizzle-orm";
import { logClientActivity } from "./activityLog";
import { lastEngagementEnd, recordEngagementEnd } from "./engagementHistory";
import { checkLegalAcceptance } from "./legalCheck";
import { ensureStudioForTrainer } from "./studioBridge";
import { retireOncologyPhysicianAuthority } from "../../shared/oncologyOwnership";
import {
  assertProfessionalClientCapacityInTx,
  ClientCapacityError,
} from "./professionalClientCapacity";

export class ActivationError extends Error {
  code: string;
  messageEs?: string;
  details?: Record<string, unknown>;
  constructor(
    code: string,
    message: string,
    extra?: { messageEs?: string; details?: Record<string, unknown> },
  ) {
    super(message);
    this.code = code;
    this.messageEs = extra?.messageEs;
    this.details = extra?.details;
    this.name = "ActivationError";
  }
}

export interface ActivationResult {
  studioId: string;
  studioName: string;
  studioType: string;
  membershipId: string;
  clientLinkId: string;
  alreadyActive: boolean;
  restored: boolean;
  ownerUserId: string;
}

export interface DeactivationResult {
  studioId: string;
  studioName: string;
  clientUserId: string;
  proUserId: string;
  source: string;
}

export interface ProCareAttribution {
  organizationId: string | null;
  locationId: string | null;
  sourceBusinessId: string | null;
  partnerRecordId: string | null;
}

/**
 * Fully activates a client under a ProCare professional in one atomic transaction.
 *
 * ## Behavioral contract: "Archive is a disconnection"
 *
 * Nobody can restore an ended relationship unilaterally. Reconnecting the same
 * client and provider needs `invitationIssuedAt`: an invitation created after the
 * relationship ended, which the client chose to accept. Without it this throws
 * FRESH_INVITATION_REQUIRED.
 *
 * Reconnect behavior (same client + same provider, fresh invitation):
 *   - Reuses the membership row as a new engagement (history is kept separately)
 *   - Resyncs assignedBuilder from users.activeBoard (current client state)
 *   - Reactivates client_links and sets is_pro_care=true
 *
 * New connection (same client + different provider):
 *   - Archives the previous relationship cleanly
 *   - Creates a new membership record for the new studio
 *
 * Guarantees all three required records exist and are active:
 *  1. studio_memberships (status = active, isArchived = false, assignedBuilder = current)
 *  2. users.is_pro_care = true
 *  3. client_links (active = true)
 *
 * Idempotent — safe to call multiple times with the same arguments.
 * Throws ActivationError for business-logic violations (self-link, conflicting active pro).
 */
export async function activateProCareClient(
  clientUserId: string,
  proUserId: string,
  source: string,
  finalizeInTransaction?: (
    tx: any,
    activation: {
      studioId: string;
      membershipId: string;
      clientLinkId: string;
      alreadyActive: boolean;
      restored: boolean;
    },
  ) => Promise<void>,
  attribution?: ProCareAttribution | null,
  invitationIssuedAt?: Date | null,
): Promise<ActivationResult> {
  if (clientUserId === proUserId) {
    throw new ActivationError("SELF_ACTIVATION", "Cannot activate a user as their own ProCare client");
  }

  // Legacy invitations may be accepted after their provider was created but
  // before automatic Studio provisioning existed. Use the same conflict-safe
  // bridge as the current provider setup instead of racing a duplicate insert.
  const ensuredStudio = await ensureStudioForTrainer(proUserId);
  if (!ensuredStudio) {
    throw new ActivationError("PRO_NOT_FOUND", `Pro user ${proUserId} not found or has no recoverable Studio`);
  }

  const studio = {
    id: ensuredStudio.studioId,
    name: ensuredStudio.studioName,
    type: ensuredStudio.studioType,
  };

  const workspace = studio.type === "clinic" ? "clinician" : "trainer";

  const result = await db.transaction(async (tx) => {
    // Serialize relationship writes for one client, including concurrent code,
    // email-link and login acceptance. No invitation can switch another request's link.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"procare-client:" + clientUserId}))`);
    // Look for an existing membership for this exact client+studio pair first (reconnect path)
    const [sameStudioMembership] = await tx
      .select()
      .from(studioMemberships)
      .where(
        and(
          eq(studioMemberships.clientUserId, clientUserId),
          eq(studioMemberships.studioId, studio.id)
        )
      );

    // Also look for a membership with any other studio (switching provider path)
    const [otherStudioMembership] = !sameStudioMembership
      ? await tx
          .select()
          .from(studioMemberships)
          .where(eq(studioMemberships.clientUserId, clientUserId))
      : [null];

    let membership;
    let alreadyActive = false;
    let restored = false;

    const isAlreadyActiveInTargetStudio = Boolean(
      sameStudioMembership &&
      sameStudioMembership.status === "active" &&
      !sameStudioMembership.isArchived,
    );

    // Every capacity-consuming transition (brand-new activation, restoring an archived
    // client, or transferring a client into a different Studio) must atomically verify
    // purchased professional client capacity under `procare-client` → `procare-capacity`
    // lock ordering. Repeated activation of an already-active client stays idempotent.
    if (!isAlreadyActiveInTargetStudio) {
      const endedAt = await lastEngagementEnd(tx, studio.id, clientUserId);
      if (endedAt && !(invitationIssuedAt && invitationIssuedAt.getTime() > endedAt.getTime())) {
        throw new ActivationError(
          "FRESH_INVITATION_REQUIRED",
          "This connection ended. A new Care Team invitation must be sent and accepted to reconnect.",
          { messageEs: "Esta conexión terminó. Para reconectarse, se debe enviar y aceptar una nueva invitación del equipo de cuidado." },
        );
      }
      try {
        await assertProfessionalClientCapacityInTx({
          tx,
          studioId: studio.id,
          studioType: studio.type,
          proUserId,
          clientUserId,
          attribution,
        });
      } catch (capErr) {
        if (capErr instanceof ClientCapacityError) {
          throw new ActivationError(capErr.code, capErr.message, {
            messageEs: capErr.messageEs,
            details: {
              activeCount: capErr.activeCount,
              capacity: capErr.capacity,
              scopeType: capErr.scopeType,
              planLookupKey: capErr.planLookupKey,
            },
          });
        }
        throw capErr;
      }
    }

    if (sameStudioMembership) {
      if (
        attribution?.organizationId
        && sameStudioMembership.organizationId
        && (
          sameStudioMembership.organizationId !== attribution.organizationId
          || (sameStudioMembership.locationId && sameStudioMembership.locationId !== attribution.locationId)
          || (sameStudioMembership.sourceBusinessId && sameStudioMembership.sourceBusinessId !== attribution.sourceBusinessId)
          || (sameStudioMembership.partnerRecordId && sameStudioMembership.partnerRecordId !== attribution.partnerRecordId)
        )
      ) {
        throw new ActivationError("ATTRIBUTION_CONFLICT", "This client already has a relationship in a different Organization.");
      }
      if (sameStudioMembership.status === "active" && !sameStudioMembership.isArchived) {
        alreadyActive = true;
        if (attribution) {
          const [stamped] = await tx.update(studioMemberships)
            .set({
              organizationId: attribution.organizationId,
              locationId: attribution.locationId,
              sourceBusinessId: attribution.sourceBusinessId,
              partnerRecordId: attribution.partnerRecordId,
            })
            .where(eq(studioMemberships.id, sameStudioMembership.id))
            .returning();
          membership = stamped;
        } else {
          membership = sameStudioMembership;
        }
      } else {
        // Reconnect to same provider — restore the existing record.
        // Fix B: resync assignedBuilder from users.activeBoard so the
        // dashboard never shows a builder that was changed while disconnected.
        const [currentUser] = await tx
          .select({ activeBoard: users.activeBoard })
          .from(users)
          .where(eq(users.id, clientUserId))
          .limit(1);

        const [updated] = await tx
          .update(studioMemberships)
          .set({
            status: "active",
            isArchived: false,
            workspace,
            joinedAt: new Date(),
            updatedAt: new Date(),
            ...(currentUser?.activeBoard
              ? { assignedBuilder: currentUser.activeBoard as any }
              : {}),
            ...(attribution?.organizationId ? {
              organizationId: attribution.organizationId,
              locationId: attribution.locationId,
              sourceBusinessId: attribution.sourceBusinessId,
              partnerRecordId: attribution.partnerRecordId,
            } : {}),
          })
          .where(eq(studioMemberships.id, sameStudioMembership.id))
          .returning();
        membership = updated;
        restored = true;

        // Reactivate the careTeamMember row that was revoked at disconnect time
        await tx
          .update(careTeamMember)
          .set({
            status: "active",
            updatedAt: new Date(),
            ...(attribution?.organizationId ? {
              organizationId: attribution.organizationId,
              locationId: attribution.locationId,
              sourceBusinessId: attribution.sourceBusinessId,
              partnerRecordId: attribution.partnerRecordId,
            } : {}),
          })
          .where(
            and(
              eq(careTeamMember.userId, clientUserId),
              eq(careTeamMember.proUserId, proUserId)
            )
          );

        console.log(
          `♻️ [ProCareActivation] Restored existing membership for client ${clientUserId} in studio ${studio.id}` +
          (currentUser?.activeBoard ? ` — resynced assignedBuilder="${currentUser.activeBoard}"` : "")
        );
      }
    } else if (otherStudioMembership) {
      // Switching provider — unique constraint allows only ONE row per client.
      // Update the existing row to point to the new studio rather than archive+insert.
      if (
        attribution?.organizationId
        && (
          otherStudioMembership.organizationId !== attribution.organizationId
          || (otherStudioMembership.locationId && otherStudioMembership.locationId !== attribution.locationId)
          || (otherStudioMembership.sourceBusinessId && otherStudioMembership.sourceBusinessId !== attribution.sourceBusinessId)
          || (otherStudioMembership.partnerRecordId && otherStudioMembership.partnerRecordId !== attribution.partnerRecordId)
        )
      ) {
        throw new ActivationError("ATTRIBUTION_CONFLICT", "This client relationship cannot be overwritten across Organizations.");
      }
      // The row is about to move; keep the previous Studio's record first.
      for (const state of ["live", "ended"] as const) {
        await recordEngagementEnd(tx, {
          studioId: otherStudioMembership.studioId, clientUserId, source: "provider_transfer", state,
        });
      }
      const [updated] = await tx
        .update(studioMemberships)
        .set({
          studioId: studio.id,
          status: "active",
          isArchived: false,
          workspace,
          joinedAt: new Date(),
          updatedAt: new Date(),
          ...(attribution?.organizationId ? {
            organizationId: attribution.organizationId,
            locationId: attribution.locationId,
            sourceBusinessId: attribution.sourceBusinessId,
            partnerRecordId: attribution.partnerRecordId,
          } : {}),
        })
        .where(eq(studioMemberships.id, otherStudioMembership.id))
        .returning();
      membership = updated;
      console.log(`🔄 [ProCareActivation] Switched provider for client ${clientUserId} to studio ${studio.id}`);
    } else {
      // Brand new relationship
      const [inserted] = await tx
        .insert(studioMemberships)
        .values({
          studioId: studio.id,
          clientUserId,
          status: "active",
          workspace,
          joinedAt: new Date(),
          ...(attribution?.organizationId ? {
            organizationId: attribution.organizationId,
            locationId: attribution.locationId,
            sourceBusinessId: attribution.sourceBusinessId,
            partnerRecordId: attribution.partnerRecordId,
          } : {}),
        })
        .returning();
      membership = inserted;
    }

    await tx.update(users).set({ isProCare: true }).where(eq(users.id, clientUserId));

    // Check for an active link to a DIFFERENT pro — that would be a conflict
    const [existingActiveLink] = await tx
      .select()
      .from(clientLinks)
      .where(and(eq(clientLinks.clientUserId, clientUserId), eq(clientLinks.active, true)));

    if (existingActiveLink && existingActiveLink.proUserId !== proUserId) {
      throw new ActivationError(
        "CLIENT_ALREADY_HAS_ACTIVE_PROFESSIONAL",
        `Client ${clientUserId} already has an active link to a different professional`
      );
    }
    if (
      existingActiveLink
      && attribution?.organizationId
      && (
        existingActiveLink.organizationId !== attribution.organizationId
        || (existingActiveLink.locationId && existingActiveLink.locationId !== attribution.locationId)
        || (existingActiveLink.sourceBusinessId && existingActiveLink.sourceBusinessId !== attribution.sourceBusinessId)
        || (existingActiveLink.partnerRecordId && existingActiveLink.partnerRecordId !== attribution.partnerRecordId)
      )
    ) {
      throw new ActivationError("ATTRIBUTION_CONFLICT", "This client relationship cannot be overwritten across Organizations.");
    }

    let clientLink;
    if (!existingActiveLink) {
      // Check for an inactive link to this same pro (reconnect path for client_links)
      const [inactiveLink] = await tx
        .select()
        .from(clientLinks)
        .where(and(eq(clientLinks.clientUserId, clientUserId), eq(clientLinks.proUserId, proUserId)));

      if (inactiveLink) {
        const [reactivated] = await tx
          .update(clientLinks)
          .set({
            active: true,
            ...(attribution?.organizationId ? {
              organizationId: attribution.organizationId,
              locationId: attribution.locationId,
              sourceBusinessId: attribution.sourceBusinessId,
              partnerRecordId: attribution.partnerRecordId,
            } : {}),
          })
          .where(eq(clientLinks.id, inactiveLink.id))
          .returning();
        clientLink = reactivated;
        console.log(`♻️ [ProCareActivation] Reactivated existing client_link for ${clientUserId} → ${proUserId}`);
      } else {
        const [inserted] = await tx
          .insert(clientLinks)
          .values({
            clientUserId,
            proUserId,
            active: true,
            ...(attribution?.organizationId ? {
              organizationId: attribution.organizationId,
              locationId: attribution.locationId,
              sourceBusinessId: attribution.sourceBusinessId,
              partnerRecordId: attribution.partnerRecordId,
            } : {}),
          })
          .returning();
        clientLink = inserted;
      }
    } else {
      if (existingActiveLink && attribution?.organizationId) {
        const [stamped] = await tx.update(clientLinks)
          .set({
            organizationId: attribution.organizationId,
            locationId: attribution.locationId,
            sourceBusinessId: attribution.sourceBusinessId,
            partnerRecordId: attribution.partnerRecordId,
          })
          .where(eq(clientLinks.id, existingActiveLink.id))
          .returning();
        clientLink = stamped;
      } else {
        clientLink = existingActiveLink;
      }
    }

    if (finalizeInTransaction) {
      await finalizeInTransaction(tx, {
        studioId: studio.id,
        membershipId: membership.id,
        clientLinkId: clientLink.id,
        alreadyActive,
        restored,
      });
    }

    return { membership, clientLink, alreadyActive, restored };
  });

  if (!result.alreadyActive) {
    const action = result.restored ? "membership_activated" : "membership_created";
    logClientActivity(
      studio.id,
      clientUserId,
      clientUserId,
      action,
      "membership",
      result.membership.id,
      { source, studioName: studio.name, restored: result.restored }
    ).catch((e) => console.error("⚠️ [ProCareActivation] Activity log failed:", e));
  }

  console.log(
    `✅ [ProCareActivation] Client ${clientUserId} activated under pro ${proUserId} ` +
    `(source: ${source}, alreadyActive: ${result.alreadyActive}, restored: ${result.restored})`
  );

  return {
    studioId: studio.id,
    studioName: studio.name,
    studioType: studio.type,
    membershipId: result.membership.id,
    clientLinkId: result.clientLink.id,
    alreadyActive: result.alreadyActive,
    restored: result.restored,
    ownerUserId: proUserId,
  };
}

/**
 * Fully deactivates a ProCare client relationship in one atomic transaction.
 *
 * Guarantees all three required records are cleared:
 *  1. studio_memberships → status='revoked', isArchived=true
 *  2. client_links → active=false
 *  3. users.is_pro_care → false (only if no other active links remain)
 *
 * Idempotent — safe to call when already disconnected.
 * Logs the disconnect event with the source (provider_archive | provider_revoke | client_self_disconnect).
 */
export async function deactivateProCareClient(
  clientUserId: string,
  proUserId: string,
  actorUserId: string,
  source: "provider_archive" | "provider_revoke" | "client_self_disconnect"
): Promise<DeactivationResult> {
  const [studio] = await db
    .select()
    .from(studios)
    .where(eq(studios.ownerUserId, proUserId));

  if (!studio) {
    throw new ActivationError("STUDIO_NOT_FOUND", `No studio found for pro ${proUserId}`);
  }

  await db.transaction(async (tx) => {
    // Same lock as activation, so ending and accepting cannot interleave.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"procare-client:" + clientUserId}))`);
    const [currentUser] = await tx
      .select({
        oncologySupportContext: users.oncologySupportContext,
      })
      .from(users)
      .where(eq(users.id, clientUserId))
      .for("update")
      .limit(1);

    if (!currentUser) {
      throw new ActivationError(
        "CLIENT_NOT_FOUND",
        "Client profile unavailable",
      );
    }

    // 1. Record the engagement, then archive + revoke the membership.
    // Repeats leave the original end date untouched.
    await recordEngagementEnd(tx, { studioId: studio.id, clientUserId, source, state: "live" });
    await tx
      .update(studioMemberships)
      .set({ status: "revoked", isArchived: true, updatedAt: new Date() })
      .where(
        and(
          eq(studioMemberships.studioId, studio.id),
          eq(studioMemberships.clientUserId, clientUserId),
          or(ne(studioMemberships.status, "revoked"), eq(studioMemberships.isArchived, false))
        )
      );

    // 2. Deactivate the client link for this specific pro
    await tx
      .update(clientLinks)
      .set({ active: false })
      .where(
        and(
          eq(clientLinks.clientUserId, clientUserId),
          eq(clientLinks.proUserId, proUserId)
        )
      );

    // 2b. Mark the careTeamMember row as revoked (keeps the row; changes its status)
    await tx
      .update(careTeamMember)
      .set({ status: "revoked", updatedAt: new Date() })
      .where(
        and(
          eq(careTeamMember.userId, clientUserId),
          eq(careTeamMember.proUserId, proUserId)
        )
      );

    // 3. Check whether any other active links remain before clearing is_pro_care
    const remainingActiveLinks = await tx
      .select()
      .from(clientLinks)
      .where(and(eq(clientLinks.clientUserId, clientUserId), eq(clientLinks.active, true)));

    const oncologyTransition = retireOncologyPhysicianAuthority(
      currentUser.oncologySupportContext ?? null,
      proUserId,
      new Date().toISOString(),
    );

    if (remainingActiveLinks.length === 0 || oncologyTransition.changed) {
      await tx.update(users).set({
        ...(remainingActiveLinks.length === 0
          ? { isProCare: false }
          : {}),
        ...(oncologyTransition.changed
          ? { oncologySupportContext: oncologyTransition.context }
          : {}),
      }).where(eq(users.id, clientUserId));
    }
  });

  // Log disconnect event
  logClientActivity(
    studio.id,
    clientUserId,
    actorUserId,
    "membership_disconnected",
    "membership",
    undefined,
    { source, disconnectedBy: actorUserId }
  ).catch((e) => console.error("⚠️ [ProCareDeactivation] Activity log failed:", e));

  console.log(
    `🔌 [ProCareDeactivation] Client ${clientUserId} disconnected from pro ${proUserId} ` +
    `(source: ${source}, actor: ${actorUserId})`
  );

  return {
    studioId: studio.id,
    studioName: studio.name,
    clientUserId,
    proUserId,
    source,
  };
}

/**
 * Self-healing check run at login / signup.
 *
 * If a user has an active studio membership but is missing is_pro_care=true
 * or a client_links record, this repairs those silently — as long as the
 * owning pro is unambiguous.
 *
 * Does NOT touch users who have a conflicting active link to a different pro.
 */
export async function selfHealProCareState(
  clientUserId: string
): Promise<{ healed: boolean; reason?: string }> {
  try {
    const [membership] = await db
      .select({
        membershipId: studioMemberships.id,
        studioId: studioMemberships.studioId,
        ownerUserId: studios.ownerUserId,
      })
      .from(studioMemberships)
      .innerJoin(studios, eq(studios.id, studioMemberships.studioId))
      .where(
        and(
          eq(studioMemberships.clientUserId, clientUserId),
          eq(studioMemberships.status, "active"),
          eq(studioMemberships.isArchived, false)
        )
      );

    if (!membership) return { healed: false };

    const [user] = await db
      .select({ isProCare: users.isProCare })
      .from(users)
      .where(eq(users.id, clientUserId));

    const [activeLink] = await db
      .select()
      .from(clientLinks)
      .where(and(eq(clientLinks.clientUserId, clientUserId), eq(clientLinks.active, true)));

    const missingProCare = !user?.isProCare;
    const missingLink = !activeLink;

    if (!missingProCare && !missingLink) return { healed: false };

    const proUserId = membership.ownerUserId;

    if (activeLink && activeLink.proUserId !== proUserId) {
      console.log(`⚠️ [SelfHeal] Client ${clientUserId} has conflicting pro link — skipping self-heal`);
      return { healed: false, reason: "conflicting_pro_link" };
    }

    if (missingProCare) {
      await db.update(users).set({ isProCare: true }).where(eq(users.id, clientUserId));
    }

    if (missingLink) {
      // Safety guard: verify legal acceptance exists before synthesising a new client_links row.
      // selfHeal is authorised only to repair technical row gaps — it must NOT silently create
      // a brand-new physician relationship that has never been through the legal acceptance gate.
      const isPhysician = membership.ownerUserId
        ? await db
            .select({ professionalRole: users.professionalRole })
            .from(users)
            .where(eq(users.id, membership.ownerUserId))
            .then(([u]) => u?.professionalRole === "physician")
        : false;

      if (isPhysician) {
        const legalCheck = await checkLegalAcceptance(clientUserId, "patient_physician");
        if (!legalCheck.allAccepted) {
          console.log(
            `⚠️ [SelfHeal] Skipping client_links repair for ${clientUserId} — physician connection ` +
            `requires legal acceptance first (missing: ${legalCheck.missing.join(", ")})`
          );
          return { healed: false, reason: "legal_acceptance_required" };
        }
      }

      await db
        .insert(clientLinks)
        .values({ clientUserId, proUserId, active: true })
        .onConflictDoNothing();
    }

    const reason = [
      missingProCare ? "is_pro_care=false" : null,
      missingLink ? "client_links missing" : null,
    ]
      .filter(Boolean)
      .join(", ");

    console.log(`🔧 [SelfHeal] Repaired client ${clientUserId}: fixed [${reason}]`);
    return { healed: true, reason };
  } catch (err) {
    console.error("⚠️ [SelfHeal] Check failed for", clientUserId, ":", err);
    return { healed: false };
  }
}
