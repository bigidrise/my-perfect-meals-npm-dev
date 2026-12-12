import { eq } from "drizzle-orm";
import { db } from "../../db";
import { users } from "@shared/schema";
import { effectiveClinicalProtocols } from "@shared/clinicalProtocolIdentity";
import { resolveCurrentGLP1MealAuthority, currentGLP1AuthorityEnabled } from "../glp1/currentMealAuthority";
import { readDevelopmentPersonalFoodSupports } from "./developmentFoodSupports";

/** Internal clinical status resolution for an already authorized subject. */
export async function resolveEffectiveClinicalProtocolStatus(
  subject: string
): Promise<string[] | null> {
  const [profile] = await db.select({
    id: users.id, specialtyConditions: users.specialtyConditions,
    specialtyCondition: users.specialtyCondition, healthConditions: users.healthConditions,
    medicalConditions: users.medicalConditions, selectedMealBuilder: users.selectedMealBuilder,
    oncologySupportContext: users.oncologySupportContext,
    thyroidType: users.thyroidType,
  }).from(users).where(eq(users.id, subject)).limit(1);
  if (!profile) return null;
  const protocols = effectiveClinicalProtocols(profile);
  // Match the existing live GLP-1 and optional-support authority; never
  // promote historical medication strings or old preferences to active use.
  if (currentGLP1AuthorityEnabled()) {
    const authority = await resolveCurrentGLP1MealAuthority({ id: subject });
    const at = protocols.indexOf("glp1");
    if (at >= 0) protocols.splice(at, 1);
    if (authority.length) protocols.push("glp1");
  }
  const personal = await readDevelopmentPersonalFoodSupports(subject);
  if (personal.has("anti_inflammatory") && !protocols.includes("anti-inflammatory")) protocols.push("anti-inflammatory");
  if (personal.has("glp1") && !protocols.includes("glp1")) protocols.push("glp1");
  return protocols;
}
