import { db } from "../db";
import { users } from "@shared/schema";
import { retireOncologyPhysicianAuthority } from "../../shared/oncologyOwnership";
import { clientLinks } from "../db/schema/procare";
import { eq, and } from "drizzle-orm";
import { sql } from "drizzle-orm";

export class ClientLinkError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "ClientLinkError";
  }
}

export async function getActiveLink(clientUserId: string) {
  const [link] = await db
    .select()
    .from(clientLinks)
    .where(
      and(
        eq(clientLinks.clientUserId, clientUserId),
        eq(clientLinks.active, true)
      )
    )
    .limit(1);

  return link ?? null;
}

export async function createLink(clientUserId: string, proUserId: string) {
  if (clientUserId === proUserId) {
    console.log(`ℹ️ [ClientLink] Skipping self-link for user=${clientUserId}`);
    return null;
  }

  const existing = await getActiveLink(clientUserId);
  if (existing) {
    if (existing.proUserId === proUserId) {
      console.log(`ℹ️ [ClientLink] Link already exists: client=${clientUserId} pro=${proUserId}`);
      return existing;
    }
    console.log(`🔄 [ClientLink] Replacing old pro=${existing.proUserId} with new pro=${proUserId} for client=${clientUserId}`);
  }

  try {
    const result = await db.transaction(async (tx) => {
      if (existing) {
        await tx
          .update(clientLinks)
          .set({ active: false })
          .where(eq(clientLinks.id, existing.id));
      }

      const [link] = await tx
        .insert(clientLinks)
        .values({ clientUserId, proUserId, active: true })
        .returning();

      return link;
    });

    console.log(`✅ [ClientLink] Created link: client=${clientUserId} pro=${proUserId}`);
    return result;
  } catch (error: any) {
    if (error?.code === "23505" && error?.constraint?.includes("single_active")) {
      throw new ClientLinkError(
        "CLIENT_ALREADY_HAS_ACTIVE_PROFESSIONAL",
        `Client ${clientUserId} already has an active professional relationship (DB constraint)`
      );
    }
    throw error;
  }
}

export async function endLink(clientUserId: string, proUserId: string) {
  const updated = await db.transaction(async (tx) => {
    const [client] = await tx
      .select({
        oncologySupportContext: users.oncologySupportContext,
      })
      .from(users)
      .where(eq(users.id, clientUserId))
      .for("update")
      .limit(1);

    if (!client) {
      throw new ClientLinkError(
        "CLIENT_NOT_FOUND",
        "Client profile unavailable"
      );
    }

    const [ended] = await tx
      .update(clientLinks)
      .set({ active: false })
      .where(
        and(
          eq(clientLinks.clientUserId, clientUserId),
          eq(clientLinks.proUserId, proUserId),
          eq(clientLinks.active, true)
        )
      )
      .returning();

    if (!ended) return null;

    const transition = retireOncologyPhysicianAuthority(
      client.oncologySupportContext ?? null,
      proUserId,
      new Date().toISOString()
    );

    if (transition.changed) {
      await tx
        .update(users)
        .set({
          oncologySupportContext: transition.context,
        })
        .where(eq(users.id, clientUserId));
    }

    return ended;
  });

  if (updated) {
    console.log(`Ended link: client=${clientUserId} pro=${proUserId}`);
  } else {
    console.log(`No active link found to end: client=${clientUserId} pro=${proUserId}`);
  }

  return { ok: true };
}
