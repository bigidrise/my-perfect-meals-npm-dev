import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import { trialAccessInvites } from "@shared/schema";
import { normalizeEmailIdentity } from "./emailIdentityService";

export type TrialAccessType = "pilot" | "client";

export interface PendingPreRegistrationAccess {
  id: string;
  normalizedEmail: string;
  accessType: TrialAccessType;
  durationDays: number;
}

export function trialSourceForAccessType(accessType: TrialAccessType): "pilot_program" | "client_access" {
  return accessType === "pilot" ? "pilot_program" : "client_access";
}

export function resolveSignupTrial(
  now: Date,
  pendingAccess: Pick<PendingPreRegistrationAccess, "accessType" | "durationDays"> | null,
) {
  // Approved subscription policy: standard new registrations receive a Free
  // membership with NO automatic 7-day trial. Temporary trial windows are
  // granted ONLY when backed by an explicit pre-registration authorization
  // (e.g. Pilot Program or Client Access invite).
  if (!pendingAccess) {
    return null;
  }
  const durationDays = pendingAccess.durationDays;
  return {
    trialStartedAt: now,
    trialEndsAt: new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000),
    trialSource: trialSourceForAccessType(pendingAccess.accessType),
    trialAccessType: pendingAccess.accessType,
    durationDays,
  };
}

export async function findPendingPreRegistrationAccess(
  email: string,
): Promise<PendingPreRegistrationAccess | null> {
  const normalizedEmail = normalizeEmailIdentity(email);
  const [row] = await db
    .select({
      id: trialAccessInvites.id,
      normalizedEmail: trialAccessInvites.normalizedEmail,
      accessType: trialAccessInvites.accessType,
      durationDays: trialAccessInvites.durationDays,
    })
    .from(trialAccessInvites)
    .where(and(
      eq(trialAccessInvites.normalizedEmail, normalizedEmail),
      isNull(trialAccessInvites.activatedAt),
      isNull(trialAccessInvites.revokedAt),
    ))
    .orderBy(desc(trialAccessInvites.invitedAt))
    .limit(1);

  return row ?? null;
}