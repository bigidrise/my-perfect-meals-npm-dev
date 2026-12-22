import { eq } from "drizzle-orm";
import { users } from "@shared/schema";
import { isCanonicalPractitionerRole, isClinicalPractitionerRole } from "@shared/professionalRoles";
import { isProCarePlanKey } from "@shared/planFeatures";
import { db } from "../db";

export interface ProvisioningAccount {
  id: string;
  professionalRole: string | null;
  isProCare: boolean | null;
}
export interface ProvisioningDependencies {
  account(userId: string): Promise<ProvisioningAccount | null>;
  demoRestricted(userId: string): Promise<boolean>;
  credentialReviewPending(userId: string): Promise<boolean>;
  agreementsCurrent(userId: string, flow: "professional" | "physician"): Promise<boolean>;
  entitled(userId: string): Promise<boolean>;
  enable(userId: string): Promise<void>;
}

/**
 * Turns on professional access only after every existing requirement is already
 * established. It grants no identity, credential, training, consent or payment,
 * never turns access off, and is safe to repeat.
 */
export function createProfessionalAccessProvisioner(deps: ProvisioningDependencies) {
  return async (userId: string): Promise<boolean> => {
    const account = await deps.account(userId);
    if (!account || account.isProCare === true) return false;
    if (!isCanonicalPractitionerRole(account.professionalRole)) return false;
    if (await deps.demoRestricted(userId)) return false;
    if (isClinicalPractitionerRole(account.professionalRole) &&
        await deps.credentialReviewPending(userId)) return false;
    const flow = account.professionalRole === "physician" ? "physician" : "professional";
    if (!await deps.agreementsCurrent(userId, flow)) return false;
    if (!await deps.entitled(userId)) return false;
    await deps.enable(userId);
    return true;
  };
}

// Imports are deferred so this module adds nothing to its callers' load graph.
export const provisionProfessionalAccess = createProfessionalAccessProvisioner({
  account: async id => (await db.select({
    id: users.id, professionalRole: users.professionalRole, isProCare: users.isProCare,
  }).from(users).where(eq(users.id, id)).limit(1))[0] ?? null,
  demoRestricted: async id =>
    !!await (await import("./demoProfessionalRepository")).readDemoRestriction(id),
  credentialReviewPending: async id =>
    (await import("./professionalIdentityCredentialBoundary")).identityRequiresIndependentCredentialReview(id),
  agreementsCurrent: async (id, flow) => {
    const { checkLegalAcceptance } = await import("./legalCheck");
    const [attestation, agreements] = await Promise.all([
      checkLegalAcceptance(id, "attestation"), checkLegalAcceptance(id, flow),
    ]);
    return attestation.allAccepted && agreements.allAccepted;
  },
  async entitled(id) {
    const [provider] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!provider) return false;
    const { providerHasProCareStudioAccess } = await import("./procareProviderAccess");
    if (!await providerHasProCareStudioAccess(provider)) return false;
    // While billing is not enforced everyone passes the check above, so also
    // require a concrete professional source before persisting anything.
    const { computeEffectiveAccess } = await import("./effectiveAccess");
    const { readIndependentStudioAccess } = await import("./independentStudioAccess");
    const [effective, independent] = await Promise.all([
      computeEffectiveAccess(provider), readIndependentStudioAccess(id),
    ]);
    return independent.billing?.state === "active" || independent.billing?.state === "ending" ||
      effective.pilotProCareAccess === true || effective.sponsoredProCareAccess === true ||
      isProCarePlanKey(effective.planLookupKey) ||
      provider.isFounder === true || provider.isSandbox === true || provider.isTester === true;
  },
  enable: async id => {
    await db.update(users).set({ isProCare: true }).where(eq(users.id, id));
  },
});
