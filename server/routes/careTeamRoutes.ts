import { Router } from "express";
import { db } from "../db";
import { careTeamMember, careInvite, careAccessCode } from "../db/schema/careTeam";
import { studios } from "../db/schema/studio";
import { users } from "@shared/schema";
import { eq, and } from "drizzle-orm";
import { nanoid } from "nanoid";
import { sendCareTeamInvite } from "../services/emailService";
import { activateProCareClient, deactivateProCareClient, ActivationError } from "../services/procareActivation";
import { requireAuth, AuthenticatedRequest, buildAuthUserWithEffectiveAccess } from "../middleware/requireAuth";
import { evaluateConsumerProCareAccess } from "@shared/procareConsumerAccess";
import {
  isCanonicalPractitionerRole,
  requiresProfessionalRoleReview,
  resolveCareTeamRequestedRole,
} from "@shared/professionalRoles";
import { requireEmailService } from "../middleware/requireEmailService";
import { checkLegalAcceptance } from "../services/legalCheck";
import { providerHasProCareStudioAccess } from "../services/procareProviderAccess";
import { ensureProviderStudioReady, isStudioProviderRole } from "../services/procareStudioReadiness";
import { requireMfa } from "../middleware/requireMfa";
import {
  findEmailIdentityCandidates,
  normalizeEmailIdentity,
  resolveEmailIdentityForUser,
} from "../services/emailIdentityService";
import { resolveProviderStudioAttribution, validateBp1Attribution } from "../services/bp1OrganizationAttributionService";
import { WorkspaceContextError } from "../services/organizationWorkspaceService";
import { createProCareInvitationExpiry } from "../lib/procareInvitationExpiry";
import { findCareInvitation, acceptStoredCareInvitation, invitationFailure, resolveInvitationAttribution, assertLiveParties } from "../services/careInvitationAcceptance";
import { resolveInvitationProviderContext } from "../services/invitationProviderContext";

const router = Router();

router.get("/", requireAuth, async (req, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;

    const members = await db
      .select()
      .from(careTeamMember)
      .where(eq(careTeamMember.userId, userId));

    res.json({ members });
  } catch (error) {
    console.error("❌ Error fetching care team:", error);
    res.status(500).json({ error: "Failed to fetch care team" });
  }
});

router.post("/invite", requireAuth, requireEmailService, requireMfa, async (req, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;

    const { email: rawEmail, role, permissions } = req.body;
    if (!rawEmail || !role || !permissions) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const email = String(rawEmail).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ error: "Invalid email format. Please enter a valid email address." });
    }

    const emailCandidates = await findEmailIdentityCandidates(email);
    if (emailCandidates.length > 1) {
      return res.status(409).json({
        error: "This email address belongs to multiple legacy accounts. Ask an administrator to resolve the account identity before sending an invitation.",
        code: "EMAIL_IDENTITY_REVIEW_REQUIRED",
      });
    }

    // Fetch caller info once — used for both self-invite check and pro detection
    const [callerUser] = await db
      .select({ id: users.id, email: users.email, professionalRole: users.professionalRole })
      .from(users)
      .where(eq(users.id, userId));

    if (!callerUser) return res.status(404).json({ error: "Account not found" });
    const callerContext = await resolveInvitationProviderContext(callerUser);
    const callerIsPro = !!callerContext;

    // Block self-invites — caller cannot invite their own email address
    if (callerUser?.email && callerUser.email.trim().toLowerCase() === email) {
      console.warn(`⚠️ [CareTeam Invite] Self-invite blocked — isPro=${callerIsPro}`);
      const msg = callerIsPro
        ? `The email you entered (${email}) matches the email registered to your professional account. Enter your client's email address instead.`
        : "You cannot send a care team invite to yourself. Enter your provider's email address.";
      return res.status(400).json({ error: msg });
    }

    // Aliases are dropdown metadata, never a way to reinterpret a persisted
    // provider account. Unknown occupations need review, not client fallback.
    if (requiresProfessionalRoleReview(callerUser?.professionalRole)) {
      return res.status(409).json({
        code: "PROFESSIONAL_ROLE_REVIEW_REQUIRED",
        error: "Your stored professional identity requires review before sending a Care Team invitation.",
      });
    }
    const invitationRole = callerContext
      ? callerContext.relationshipRole
      : resolveCareTeamRequestedRole(role);
    if (!invitationRole) {
      return res.status(400).json({
        code: "UNSUPPORTED_REQUESTED_PROVIDER_ROLE",
        error: "Choose a supported practitioner category. This role cannot be safely mapped to an authorized professional identity.",
      });
    }

    // A provider invite must always have a canonical Studio ready before the
    // invitation is persisted. This prevents an account from signing up into
    // an orphaned provider relationship when a legacy provider has no Studio.
    let providerAttribution: Awaited<ReturnType<typeof resolveProviderStudioAttribution>> | null = null;
    if (callerIsPro) {
      const provisioned = await ensureProviderStudioReady(userId);
      if (!provisioned.ok) {
        return res.status(403).json({
          error: provisioned.message,
          code: provisioned.code,
          flow: provisioned.flow,
          missing: provisioned.missing,
          setupRequired: true,
        });
      }
      const [providerStudio] = await db.select().from(studios)
        .where(eq(studios.ownerUserId, userId)).limit(1);
      if (!providerStudio) return res.status(403).json({ error: "Provider Studio could not be resolved." });
      const selectedWorkspace =
        typeof req.session?.activeOrganizationId === "string"
        && typeof req.session?.activeLocationId === "string"
          ? {
              organizationId: req.session.activeOrganizationId,
              locationId: req.session.activeLocationId,
            }
          : null;
      try {
        providerAttribution = await resolveInvitationAttribution(userId, providerStudio, selectedWorkspace);
      } catch (error) {
        const workspaceError = error as any;
        if (workspaceError?.code && workspaceError?.status) {
          return res.status(workspaceError.status).json({
            error: workspaceError.message,
            code: workspaceError.code,
          });
        }
        throw error;
      }
    }

    console.log(`📧 Care Team invite request - role: ${invitationRole}`);

    const inviteCode = `MP-${nanoid(4).toUpperCase()}-${nanoid(3).toUpperCase()}`;
    const urlToken = nanoid(32);
    const expiresAt = createProCareInvitationExpiry();

    let member = null;
    if (!callerIsPro) {
      const [m] = await db
        .insert(careTeamMember)
        .values({
          userId,
          name: email.split("@")[0],
          email,
          role: invitationRole,
          status: "pending",
          permissions,
        })
        .returning();
      member = m;
    } else {
      console.log("ℹ️ [CareTeam Invite] Pro caller inviting patient — deferring careTeamMember creation to /connect");
    }

    await db.insert(careInvite).values({
      userId,
      ...(callerIsPro
        ? { providerUserId: userId, clientUserId: emailCandidates[0]?.id ?? null }
        : { clientUserId: userId, providerUserId: emailCandidates[0]?.id ?? null }),
      email,
      role: invitationRole,
      permissions,
      inviteCode,
      urlToken,
      expiresAt,
      ...(providerAttribution ? {
        organizationId: providerAttribution.organizationId,
        locationId: providerAttribution.locationId,
        sourceBusinessId: providerAttribution.sourceBusinessId,
        partnerRecordId: providerAttribution.partnerRecordId,
      } : {}),
    });

    await sendCareTeamInvite({
      to: email,
      patientName: "Your client",
      inviteCode,
      urlToken,
      role: invitationRole,
    });

    res.json({ member: member ?? { email, role: invitationRole, status: "pending" } });
  } catch (error) {
    if (error instanceof Error && "code" in error && "status" in error) {
      return invitationFailure(res, error);
    }
    console.error("❌ Error sending invite:", error);
    res.status(500).json({ error: "Failed to send invite" });
  }
});

router.post("/connect", requireAuth, requireMfa, async (req, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;

    const { code } = req.body;
    if (!code) {
      return res.status(400).json({ error: "Missing code" });
    }

    const trimmedCode = String(code).trim();
    const resolvedInvitation = await findCareInvitation("code", trimmedCode);
    if (resolvedInvitation) {
      try {
        const connected = await acceptStoredCareInvitation(resolvedInvitation, userId);
        return res.json({ member: connected.member, studio: {
          studioId: connected.studioId, studioName: connected.studioName, membershipId: connected.membershipId,
          ownerUserId: connected.ownerUserId,
        } });
      } catch (error) { return invitationFailure(res, error); }
    }
    console.log(`🔍 [CareTeam Connect] Attempting code: "${trimmedCode}"`);

    // Email-bound Care Team and Studio invites use the canonical path above.
    // Only legacy reusable provider access codes reach the remainder.
    const invite: any = null;

    const [accessCodeRow] = !invite
      ? await db.select().from(careAccessCode).where(eq(careAccessCode.code, trimmedCode))
      : [null];

    if (!invite && !accessCodeRow) {
      return res.status(400).json({ error: "Invalid code" });
    }

    // An email-delivered invite may be redeemed only by the one verified
    // account that owns its address. Legacy case-variant rows are deliberately
    // paused for admin review rather than letting a forwarded code choose one.
    if (invite) {
      const identity = await resolveEmailIdentityForUser(userId);
      if (identity.candidates.length > 1) {
        return res.status(409).json({
          error: "EMAIL_IDENTITY_REVIEW_REQUIRED",
          message: "This email address is linked to multiple legacy accounts. An administrator must review the account before this invitation can be accepted.",
        });
      }
      if (
        identity.status !== "unique" ||
        normalizeEmailIdentity(identity.user.email) !== normalizeEmailIdentity(invite.email)
      ) {
        return res.status(403).json({
          error: "This invitation was sent to a different email address. Please sign in with the invited account.",
        });
      }
    }
    // Invitations can originate from either party. Resolve identities from
    // persisted users before applying any provider or consumer checks.
    const [inviter] = invite
      ? await db.select().from(users).where(eq(users.id, invite.userId))
      : [null];
    if (invite && !inviter) {
      return res.status(400).json({ error: "Invitation creator not found" });
    }
    if (invite && requiresProfessionalRoleReview(inviter?.professionalRole)) {
      return res.status(409).json({
        code: "PROFESSIONAL_ROLE_REVIEW_REQUIRED",
        error: "The invitation creator's stored professional identity requires review before connecting.",
      });
    }
    const inviterIsPro = !!invite && isStudioProviderRole(inviter?.professionalRole);
    const clientUserId = invite && !inviterIsPro ? invite.userId : userId;
    const proUserId = invite
      ? inviterIsPro ? invite.userId : userId
      : accessCodeRow!.proUserId;

    // Resolve provider access from their effective plan. A sponsored Clinical
    // Business professional has no personal ProCare plan key, so reading only
    // users.planLookupKey would incorrectly reject a valid provider.
    // The accepting actor is the client only for provider-originated invites
    // and access codes. Client-originated invites require the inviter's current
    // effective access, not the accepting professional's subscription.
    const [pro] = await db
      .select({
        id: users.id,
        professionalRole: users.professionalRole,
        planLookupKey: users.planLookupKey,
        personalPlanLookupKey: users.personalPlanLookupKey,
        isFounder: users.isFounder,
        isSandbox: users.isSandbox,
        isTester: users.isTester,
        trialEndsAt: users.trialEndsAt,
      })
      .from(users)
      .where(eq(users.id, proUserId));

    // ── Subscription gates ────────────────────────────────────────────────────
    // Consumer eligibility is role-aware: Pro+ may connect to a coach/trainer;
    // physician and other clinical relationships remain Clinical-only.
    const authUser = clientUserId === userId
      ? (req as AuthenticatedRequest).authUser
      : await buildAuthUserWithEffectiveAccess(inviter);
    const accessCodeProviderContext = pro ? await resolveInvitationProviderContext(pro) : null;
    const eligibility = evaluateConsumerProCareAccess({
      accessTier: authUser.accessTier,
      planLookupKey: authUser.planLookupKey,
      providerRole: accessCodeProviderContext?.relationshipRole ?? pro?.professionalRole,
      isInternalAccount: authUser.isFounder || authUser.isSandbox || authUser.isTester,
    });

    if (!eligibility.allowed && "code" in eligibility) {
      console.log(`🔒 [CareTeam Connect] Blocked — code=${eligibility.code}; tier=${eligibility.consumerTier}`);
      return res.status(403).json({
        error: eligibility.code,
        code: eligibility.code,
        requiredTier: eligibility.requiredTier,
        message: eligibility.message,
      });
    }

    if (!pro || !(await providerHasProCareStudioAccess(pro))) {
      console.log(`🔒 [CareTeam Connect] Blocked — coach ${proUserId} lacks active ProCare subscription`);
      return res.status(403).json({
        error: "COACH_NOT_SUBSCRIBED",
        message: "This provider does not have an active ProCare subscription.",
      });
    }
    await assertLiveParties(proUserId, clientUserId);
    const providerReadiness = await ensureProviderStudioReady(proUserId);
    if (!providerReadiness.ok) return res.status(403).json({ error: providerReadiness.code, message: providerReadiness.message });
    // ── End subscription gates ────────────────────────────────────────────────

    const isPhysician = pro?.professionalRole === "physician";
    const legalFlow = isPhysician ? "patient_physician" : "client";

    const clientCheck = await checkLegalAcceptance(clientUserId, legalFlow);
    if (!clientCheck.allAccepted) {
      return res.status(409).json({
        code: "LEGAL_REACCEPT_REQUIRED",
        missing: clientCheck.missing,
        flow: legalFlow,
        professionalRole: pro?.professionalRole || "trainer",
        legalForCurrentUser: clientUserId === userId,
        error: isPhysician
          ? "Please accept all required patient agreements before connecting with your physician."
          : "Please accept all required legal documents before connecting with a coach.",
      });
    }

    if (invite) {
      if (new Date() > invite.expiresAt) {
        return res.status(400).json({ error: "Invite expired" });
      }

      let activation;
      try {
        if (invite.organizationId && invite.locationId) {
          await validateBp1Attribution({
            organizationId: invite.organizationId,
            locationId: invite.locationId,
            sourceBusinessId: invite.sourceBusinessId,
            partnerRecordId: invite.partnerRecordId,
          });
        }
        activation = await activateProCareClient(clientUserId, proUserId, "care_team_connect_code", undefined, {
          organizationId: invite.organizationId,
          locationId: invite.locationId,
          sourceBusinessId: invite.sourceBusinessId,
          partnerRecordId: invite.partnerRecordId,
        });
      } catch (err) {
        if (err instanceof ActivationError) {
          if (err.code === "CLIENT_ALREADY_HAS_ACTIVE_PROFESSIONAL") {
            return res.status(409).json({ error: err.code, message: err.message });
          }
          if (err.code === "SELF_ACTIVATION") {
            return res.status(400).json({ error: "You cannot connect to your own provider code." });
          }
        }
        if (err instanceof WorkspaceContextError) {
          return res.status(err.status).json({ error: err.message, code: err.code });
        }
        throw err;
      }

      const [existingMember] = await db
        .select()
        .from(careTeamMember)
        .where(
          and(
            eq(careTeamMember.userId, invite.userId),
            eq(careTeamMember.email, invite.email)
          )
        );

      let finalMember;

      if (existingMember) {
        if (inviterIsPro) {
          await db.delete(careTeamMember).where(eq(careTeamMember.id, existingMember.id));
          const [newMember] = await db
            .insert(careTeamMember)
            .values({
              userId: clientUserId,
              proUserId,
              // Active relationship labels use the provider identity validated
              // above, never the legacy invitation's requested/display category.
              role: accessCodeProviderContext?.relationshipRole ?? pro.professionalRole!,
              name: existingMember.name,
              email: existingMember.email,
              status: "active",
              permissions: existingMember.permissions,
            ...(invite.organizationId ? {
              organizationId: invite.organizationId,
              locationId: invite.locationId,
              sourceBusinessId: invite.sourceBusinessId,
              partnerRecordId: invite.partnerRecordId,
            } : {}),
            })
            .returning();
          finalMember = newMember;
          console.log(`✅ [CareTeam Connect] Replaced inverted careTeamMember`);
        } else {
          const [updatedMember] = await db
            .update(careTeamMember)
            .set({ proUserId, role: accessCodeProviderContext?.relationshipRole ?? pro.professionalRole!, status: "active", updatedAt: new Date() })
            .where(eq(careTeamMember.id, existingMember.id))
            .returning();
          finalMember = updatedMember;
        }
      } else {
        const [newMember] = await db
          .insert(careTeamMember)
          .values({
            userId: clientUserId,
            proUserId,
            name: invite.email.split("@")[0],
            email: invite.email,
            role: accessCodeProviderContext?.relationshipRole ?? pro.professionalRole!,
            status: "active",
            permissions: invite.permissions,
            ...(invite.organizationId ? {
              organizationId: invite.organizationId,
              locationId: invite.locationId,
              sourceBusinessId: invite.sourceBusinessId,
              partnerRecordId: invite.partnerRecordId,
            } : {}),
          })
          .returning();
        finalMember = newMember;
        console.log(`✅ [CareTeam Connect] Created careTeamMember`);
      }

      await db
        .update(careInvite)
        .set({ accepted: true })
        .where(eq(careInvite.id, invite.id));


      return res.json({
        member: finalMember,
        studio: {
          studioId: activation.studioId,
          studioName: activation.studioName,
          membershipId: activation.membershipId,
        },
      });
    }

    if (accessCodeRow) {
      if (new Date() > accessCodeRow.expiresAt) {
        return res.status(400).json({ error: "Code expired" });
      }

      let activation;
      try {
        activation = await activateProCareClient(clientUserId, proUserId, "care_team_access_code");
      } catch (err) {
        if (err instanceof ActivationError) {
          // A reusable access code is not a fresh invitation.
          if (err.code === "FRESH_INVITATION_REQUIRED") {
            return res.status(409).json({ error: err.code, code: err.code, message: err.message, messageEs: err.messageEs });
          }
          if (err.code === "CLIENT_ALREADY_HAS_ACTIVE_PROFESSIONAL") {
            return res.status(409).json({ error: err.code, message: err.message });
          }
          if (err.code === "SELF_ACTIVATION") {
            return res.status(400).json({ error: "You cannot connect to your own provider code." });
          }
        }
        throw err;
      }

      // Reconnect / provider-switch path for careTeamMember:
      // 1. Prefer an exact match for this user + this provider
      // 2. If none found, insert fresh — do NOT randomly grab an unrelated historical row
      const [exactMatch] = await db
        .select()
        .from(careTeamMember)
        .where(
          and(
            eq(careTeamMember.userId, clientUserId),
            eq(careTeamMember.proUserId, proUserId)
          )
        );

      let member;
      if (exactMatch) {
        // Reactivate the exact relationship for this provider
        const [updated] = await db
          .update(careTeamMember)
          .set({ status: "active", updatedAt: new Date() })
          .where(eq(careTeamMember.id, exactMatch.id))
          .returning();
        member = updated;
        console.log(`♻️ [CareTeam Connect] Reactivated careTeamMember for ${userId} → ${accessCodeRow.proUserId}`);
      } else {
        const [inserted] = await db
          .insert(careTeamMember)
          .values({
            userId: clientUserId,
            proUserId,
            name: `Linked-${trimmedCode.slice(-4)}`,
            role: accessCodeProviderContext?.relationshipRole ?? pro.professionalRole!,
            status: "active",
            permissions: {
              canViewMacros: true,
              canAddMeals: false,
              canEditPlan: false,
            },
          })
          .returning();
        member = inserted;
        console.log(`✅ [CareTeam Connect] Created careTeamMember for ${userId} → ${accessCodeRow.proUserId}`);
      }


      return res.json({
        member,
        studio: {
          studioId: activation.studioId,
          studioName: activation.studioName,
          membershipId: activation.membershipId,
        },
      });
    }
  } catch (error) {
    console.error("❌ Error connecting with code:", error);
    if (error instanceof Error && "code" in error && "status" in error) {
      return invitationFailure(res, error);
    }
    res.status(500).json({ error: "Failed to connect" });
  }
});

router.post("/:id/approve", requireAuth, async (req, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const { id } = req.params;

    const [existing] = await db
      .select()
      .from(careTeamMember)
      .where(and(eq(careTeamMember.id, id), eq(careTeamMember.userId, userId)));

    if (!existing) {
      return res.status(404).json({ error: "Member not found" });
    }

    if (existing.status === "pending") return res.status(409).json({
      code: "INVITATION_ACCEPTANCE_REQUIRED",
      error: "The invited account must accept its email link or code before this connection can become active.",
    });
    if (existing.status === "revoked") return res.status(409).json({
      code: "FRESH_INVITATION_REQUIRED",
      error: "This connection ended. A new Care Team invitation must be sent and accepted to reconnect.",
    });
    await db
      .update(careTeamMember)
      .set({ status: "active", updatedAt: new Date() })
      .where(eq(careTeamMember.id, id));

    res.json({ ok: true });
  } catch (error) {
    console.error("❌ Error approving member:", error);
    res.status(500).json({ error: "Failed to approve member" });
  }
});

router.post("/:id/revoke", requireAuth, async (req, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const { id } = req.params;

    const [existing] = await db
      .select()
      .from(careTeamMember)
      .where(and(eq(careTeamMember.id, id), eq(careTeamMember.userId, userId)));

    if (!existing) {
      return res.status(404).json({ error: "Member not found" });
    }

    // Mark careTeamMember as revoked
    await db
      .update(careTeamMember)
      .set({ status: "revoked", updatedAt: new Date() })
      .where(eq(careTeamMember.id, id));

    // Full ProCare deactivation (all 3 invariant records)
    if (existing.status === "pending" && existing.email) {
      await db.update(careInvite).set({ revokedAt: new Date() }).where(and(
        eq(careInvite.userId, existing.userId), eq(careInvite.email, existing.email), eq(careInvite.accepted, false)));
    }
    if (existing.proUserId) {
      try {
        await deactivateProCareClient(existing.userId, existing.proUserId, userId, "provider_revoke");
      } catch (deactivateErr) {
        console.error("⚠️ [CareTeam Revoke] deactivateProCareClient failed:", deactivateErr);
        // Without a Studio there is nothing else to revoke. Anything else means
        // access may remain, so never report success; retrying is safe.
        if (!(deactivateErr instanceof ActivationError && deactivateErr.code === "STUDIO_NOT_FOUND")) {
          return res.status(500).json({ error: "Failed to revoke member" });
        }
      }
    }

    res.json({ ok: true });
  } catch (error) {
    console.error("❌ Error revoking member:", error);
    res.status(500).json({ error: "Failed to revoke member" });
  }
});

export default router;
