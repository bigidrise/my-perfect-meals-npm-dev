import { sql } from "drizzle-orm";
import { CLINICAL_PRACTITIONER_ROLES, isClinicalPractitionerRole } from "@shared/professionalRoles";

/**
 * Founder policy: a clinician enters their license number and is responsible for
 * its accuracy. My Perfect Meals records it and does not verify it. Studios
 * already marked verified keep qualifying.
 */
export function hasLicenseOnFile(provider: {
  professionalRole: string | null;
  credentialNumber?: string | null;
  verificationStatus?: string | null;
}): boolean {
  if (provider.verificationStatus === "verified") return true;
  return isClinicalPractitionerRole(provider.professionalRole) && !!provider.credentialNumber?.trim();
}

const roles = CLINICAL_PRACTITIONER_ROLES.map(role => `'${role}'`).join(",");

/** The same rule for SQL that joins `studios` under the given fixed alias. */
export function providerLicenseSql(studioAlias: "s" | "st" | "studios"): string {
  return `(${studioAlias}.verification_status='verified' OR EXISTS (SELECT 1 FROM users licensed
    WHERE licensed.id=${studioAlias}.owner_user_id AND licensed.professional_role IN (${roles})
      AND btrim(coalesce(licensed.credential_number,''))<>''))`;
}

export const providerLicenseCondition = () => sql.raw(providerLicenseSql("studios"));
