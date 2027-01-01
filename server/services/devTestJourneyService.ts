import { or, like } from "drizzle-orm";
import { creators } from "../db/schema/creators";
import { creatorMeals } from "../db/schema/creatorMeals";
import { creatorSystemConfigs } from "../db/schema/creatorSystemConfigs";
import { creatorOnboardingSubmissions } from "../db/schema/creatorOnboardingSubmissions";
import {
  chefSignatureItems,
  chefSignatureCollections,
  chefSignatureCollectionItems,
} from "../db/schema/chefSignatureLibrary";
import { chefSignatureImports } from "../db/schema/chefSignatureImports";
import {
  mapQuestionnaireToSystemConfig,
  type OnboardingAnswers,
} from "./creatorSystems/mapQuestionnaireToSystemConfig";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { withHarnessBillingGrant, withHarnessDeletionGrant } from "./devTestBillingGrant";
import { users } from "@shared/schema";
import {
  getEntitlementsForTier,
  getTierForLookupKey,
  type PlanLookupKey,
} from "@shared/planFeatures";
import {
  MARKETING_COACHING_MODULE_IDS,
  PLATFORM_MASTERY_LESSON_IDS,
  SPECIALIST_CERTIFICATION_TYPE,
} from "@shared/academyProgression";
import {
  certificationModuleProgress,
  certificationQuizAttempts,
  userCertifications,
} from "../db/schema/certifications";
import { businesses, businessMembers } from "../db/schema/business";
import { studios, studioBilling, studioMemberships } from "../db/schema/studio";
import { PROCARE_CERTIFICATION_TYPE } from "./procareCertification";
import { eraseAccount } from "./professionalAccountErasure";
import { sendCertificationCompleteEmail, sendTrialStartEmail } from "./emailService";
import { clearDevEmails } from "./devEmailInbox";
import { clearSimulatedRewardfulForJourney } from "./devRewardfulSimulator";
import {
  buildDisposableDevTestEmail,
  extractJourneyIdFromEmail,
  isDevTestHarnessEnabled,
  isDisposableDevTestEmail,
} from "./devTestGuard";

export type DevJourneyType =
  | "new_customer"
  | "affiliate_creator"
  | "chef_studio"
  | "business_organization"
  | "trainer_studio"
  | "physician_clinic";

export type DevStartingPoint =
  | "start_from_registration"
  | "start_at_academy"
  | "start_activated";

export type DevBillingState =
  | "active"
  | "trialing"
  | "past_due"
  | "payment_failed"
  | "canceled"
  | "free";

export type DevAcademyStage =
  | "phase1"
  | "phase2_specialist"
  | "procare_training"
  | "reset";

export interface DevTestPersona {
  userId: string;
  email: string;
  username: string;
  label: string;
  roleKind: "primary" | "client";
  professionalRole: string | null;
}

export interface DevTestJourney {
  journeyId: string;
  founderUserId: string;
  journeyType: DevJourneyType;
  language: "en" | "es";
  startingPoint: DevStartingPoint;
  suggestedRegistrationEmail: string;
  suggestedRegistrationPassword: string;
  recommendedLandingRoute: string;
  /** Explicitly tracks every stage that was simulated/jumped rather than genuinely walked through. */
  simulatedStages: string[];
  personas: DevTestPersona[];
  organizationId: string | null;
  studioId: string | null;
  createdAt: string;
}

export interface DevSubscriptionOption {
  lookupKey: PlanLookupKey;
  label: string;
  category: "consumer" | "trainer" | "physician" | "business";
}

/**
 * Canonical subscription catalog — strictly derived from shared/planFeatures.ts.
 * Zero invented or outdated tier names.
 */
export const DEV_CANONICAL_SUBSCRIPTION_OPTIONS: DevSubscriptionOption[] = [
  { lookupKey: "mpm_free", label: "Free (mpm_free)", category: "consumer" },
  { lookupKey: "mpm_basic", label: "Essential (mpm_basic)", category: "consumer" },
  { lookupKey: "mpm_premium", label: "Pro (mpm_premium)", category: "consumer" },
  { lookupKey: "mpm_ultimate", label: "Clinical / Ultimate (mpm_ultimate)", category: "consumer" },
  { lookupKey: "mpm_trainer_5", label: "Trainer Studio — 5 Clients (mpm_trainer_5)", category: "trainer" },
  { lookupKey: "mpm_trainer_10", label: "Trainer Studio — 10 Clients (mpm_trainer_10)", category: "trainer" },
  { lookupKey: "mpm_trainer_25", label: "Trainer Studio — 25 Clients (mpm_trainer_25)", category: "trainer" },
  { lookupKey: "mpm_trainer_50", label: "Trainer Studio — 50 Clients (mpm_trainer_50)", category: "trainer" },
  { lookupKey: "mpm_physician_50", label: "Physician Clinic — 50 Patients (mpm_physician_50)", category: "physician" },
  { lookupKey: "mpm_physician_150", label: "Physician Clinic — 150 Patients (mpm_physician_150)", category: "physician" },
  { lookupKey: "clinical_business_monthly", label: "Business Suite Organization (clinical_business_monthly)", category: "business" },
];

const ALLOWED_LOOKUP_KEYS = new Set<string>(
  DEV_CANONICAL_SUBSCRIPTION_OPTIONS.map((opt) => opt.lookupKey),
);

const journeys = new Map<string, DevTestJourney>();

function assertDevHarnessEnabled(): void {
  if (!isDevTestHarnessEnabled()) {
    throw new Error("Development Test Harness is disabled outside local Development.");
  }
}

function assertDisposableEmail(email: string | null | undefined, context: string): void {
  if (!isDisposableDevTestEmail(email)) {
    throw new Error(`Refused ${context}: target account is not a disposable Development test identity.`);
  }
}

export function listJourneysForFounder(founderUserId: string): DevTestJourney[] {
  if (!isDevTestHarnessEnabled()) return [];
  return Array.from(journeys.values())
    .filter((j) => j.founderUserId === founderUserId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getJourneyById(journeyId: string | null | undefined): DevTestJourney | null {
  if (!isDevTestHarnessEnabled() || !journeyId) return null;
  return journeys.get(journeyId) ?? null;
}

function addSimulatedStage(journey: DevTestJourney | null, stage: string): void {
  if (!journey) return;
  if (!journey.simulatedStages.includes(stage)) {
    journey.simulatedStages.push(stage);
  }
}

function resolveLandingRoute(journeyType: DevJourneyType, startingPoint: DevStartingPoint): string {
  if (journeyType === "chef_studio") {
    if (startingPoint === "start_from_registration") {
      return "/auth?mode=signup&returnTo=%2Fbusiness-center%2Fcreator-studio";
    }
    if (startingPoint === "start_at_academy") {
      return "/business-center/creator-studio/start?program=launch";
    }
    return "/business-center/creator-studio/workspace";
  }
  if (startingPoint === "start_from_registration") return "/auth";
  if (startingPoint === "start_at_academy") return "/academy";
  switch (journeyType) {
    case "affiliate_creator":
      return "/partnerships";
    case "business_organization":
      return "/business";
    case "trainer_studio":
      return "/pro/studio";
    case "physician_clinic":
      return "/pro/clinic";
    default:
      return "/dashboard";
  }
}

async function createDisposableUser(params: {
  journeyId: string;
  roleTag: string;
  firstName: string;
  lastName: string;
  language: "en" | "es";
  onboardingComplete: boolean;
  planLookupKey: PlanLookupKey;
  billingState: DevBillingState;
  professionalRole?: "trainer" | "physician" | "business" | null;
  professionalCategory?: "certified" | "experienced" | "non_certified" | null;
  isProCare?: boolean;
  credentialType?: string | null;
  credentialBody?: string | null;
  credentialNumber?: string | null;
  /** Chef Studio journeys only: permit this one account to hold simulated paid state. */
  simulatedBilling?: boolean;
}): Promise<typeof users.$inferSelect> {
  assertDevHarnessEnabled();
  const email = buildDisposableDevTestEmail(params.journeyId, params.roleTag);
  assertDisposableEmail(email, "createDisposableUser");

  const username = `devtest_${params.journeyId}_${params.roleTag}`.toLowerCase().slice(0, 48);
  const passwordHash = await bcrypt.hash(`DevTest!${params.journeyId}`, 8);
  const now = new Date();
  const tier = getTierForLookupKey(params.planLookupKey);
  const entitlements =
    params.billingState === "canceled" || params.billingState === "payment_failed" || params.billingState === "free"
      ? getEntitlementsForTier("free")
      : getEntitlementsForTier(tier);

  const trialEndsAt =
    params.billingState === "trialing"
      ? new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
      : null;

  const subscriptionStatus =
    params.billingState === "canceled"
      ? "cancelled"
      : params.billingState === "payment_failed"
        ? "past_due"
        : params.billingState === "free"
          ? "inactive"
          : params.billingState;

  const effectiveLookupKey =
    params.billingState === "canceled" || params.billingState === "payment_failed" || params.billingState === "free"
      ? "mpm_free"
      : params.planLookupKey;

  const insert = async () => await db
    .insert(users)
    .values({
      email,
      username,
      password: passwordHash,
      firstName: params.firstName,
      lastName: params.lastName,
      role: "client",
      // CRITICAL: Keep isSandbox/isTester/isFounder FALSE so real paywalls,
      // eligibility, Academy, Affiliate, Organization, and ProCare rules execute!
      isSandbox: false,
      isTester: false,
      isFounder: false,
      isAdmin: false,
      isProCare: Boolean(params.isProCare),
      professionalRole: params.professionalRole ?? null,
      professionalCategory: params.professionalCategory ?? null,
      credentialType: params.credentialType ?? null,
      credentialBody: params.credentialBody ?? null,
      credentialNumber: params.credentialNumber ?? null,
      plan: effectiveLookupKey === "mpm_free" ? "free" : tier,
      planLookupKey: effectiveLookupKey,
      personalPlanLookupKey: effectiveLookupKey,
      entitlements,
      subscriptionStatus,
      trialStartedAt: trialEndsAt ? now : null,
      trialEndsAt,
      trialSource: trialEndsAt ? "signup_trial" : null,
      preferredLanguage: params.language,
      onboardingCompletedAt: params.onboardingComplete ? now : null,
      dailyCalorieTarget: params.onboardingComplete ? 2000 : null,
      dailyProteinTarget: params.onboardingComplete ? 150 : null,
      dailyCarbsTarget: params.onboardingComplete ? 200 : null,
      dailyFatTarget: params.onboardingComplete ? 65 : null,
      // Chef Studio test accounts also need the saved body profile the app
      // requires before leaving the Macro Calculator (cm / kg).
      ...(params.simulatedBilling ? { age: 35, height: 178, weight: 80 } : {}),
    })
    .returning();
  const [created] = params.simulatedBilling
    ? await withHarnessBillingGrant(email, insert)
    : await insert();

  return created;
}

export async function startDevTestJourney(params: {
  founderUserId: string;
  journeyType: DevJourneyType;
  language: "en" | "es";
  startingPoint: DevStartingPoint;
}): Promise<{ journey: DevTestJourney; primaryUser: typeof users.$inferSelect | null }> {
  assertDevHarnessEnabled();

  const journeyId = crypto.randomBytes(4).toString("hex");
  const suggestedRegistrationEmail = buildDisposableDevTestEmail(journeyId, "primary");
  const suggestedRegistrationPassword = `DevTest!${journeyId}`;

  const journey: DevTestJourney = {
    journeyId,
    founderUserId: params.founderUserId,
    journeyType: params.journeyType,
    language: params.language,
    startingPoint: params.startingPoint,
    suggestedRegistrationEmail,
    suggestedRegistrationPassword,
    recommendedLandingRoute: resolveLandingRoute(params.journeyType, params.startingPoint),
    simulatedStages: [],
    personas: [],
    organizationId: null,
    studioId: null,
    createdAt: new Date().toISOString(),
  };

  // Start from Registration = zero simulated state; founder walks through real /auth signup!
  if (params.startingPoint === "start_from_registration") {
    journeys.set(journeyId, journey);
    return { journey, primaryUser: null };
  }

  let planLookupKey: PlanLookupKey = "mpm_premium";
  let billingState: DevBillingState = "active";
  let professionalRole: "trainer" | "physician" | "business" | null = null;
  let professionalCategory: "certified" | "experienced" | "non_certified" | null = null;
  let isProCare = false;
  let credentialType: string | null = null;
  let credentialBody: string | null = null;
  let credentialNumber: string | null = null;
  let firstName = "Test";
  let lastName = "Customer";

  if (params.startingPoint === "start_at_academy") {
    journey.simulatedStages.push("account_created", "onboarding");
    if (params.journeyType === "trainer_studio") {
      firstName = "Test";
      lastName = "Trainer";
      professionalRole = "trainer";
      professionalCategory = "certified";
      planLookupKey = "mpm_trainer_10";
      isProCare = true;
    } else if (params.journeyType === "physician_clinic") {
      firstName = "Dr. Test";
      lastName = "Physician";
      professionalRole = "physician";
      professionalCategory = "certified";
      planLookupKey = "mpm_physician_50";
      isProCare = true;
    } else if (params.journeyType === "business_organization") {
      firstName = "Test";
      lastName = "Owner";
      professionalRole = "business";
      planLookupKey = "clinical_business_monthly";
    } else if (params.journeyType === "affiliate_creator") {
      firstName = "Test";
      lastName = "Creator";
      planLookupKey = "mpm_premium";
    } else {
      // Approved Free-only standard consumer policy: no unauthorized 7-day trial
      planLookupKey = "mpm_free";
      billingState = "free";
    }
  } else {
    // start_activated
    journey.simulatedStages.push("account_created", "onboarding", "subscription_activated");
    if (params.journeyType === "trainer_studio") {
      firstName = "Test";
      lastName = "Trainer";
      professionalRole = "trainer";
      professionalCategory = "certified";
      planLookupKey = "mpm_trainer_10";
      isProCare = true;
      credentialType = "Certified Personal Trainer";
      credentialBody = "NASM";
      credentialNumber = `DEV-CPT-${journeyId.toUpperCase()}`;
      journey.simulatedStages.push("studio_provisioned");
    } else if (params.journeyType === "physician_clinic") {
      firstName = "Dr. Test";
      lastName = "Physician";
      professionalRole = "physician";
      professionalCategory = "certified";
      planLookupKey = "mpm_physician_50";
      isProCare = true;
      credentialType = "Physician (MD)";
      credentialBody = "State Medical Board (DEV)";
      credentialNumber = `DEV-MD-${journeyId.toUpperCase()}`;
      journey.simulatedStages.push("physician_credentials", "clinic_provisioned");
    } else if (params.journeyType === "business_organization") {
      firstName = "Test";
      lastName = "Owner";
      professionalRole = "business";
      planLookupKey = "clinical_business_monthly";
      journey.simulatedStages.push("organization_activated");
    } else if (params.journeyType === "affiliate_creator") {
      firstName = "Test";
      lastName = "Creator";
      planLookupKey = "mpm_ultimate";
    } else {
      planLookupKey = "mpm_ultimate";
    }
  }

  if (params.journeyType === "chef_studio") {
    firstName = "Test";
    lastName = "Chef";
    planLookupKey = "mpm_ultimate";
    billingState = "active";
  }

  const primaryUser = await createDisposableUser({
    journeyId,
    roleTag: "primary",
    firstName,
    lastName,
    language: params.language,
    onboardingComplete: true,
    planLookupKey,
    billingState,
    simulatedBilling: params.journeyType === "chef_studio",
    professionalRole,
    professionalCategory,
    isProCare,
    credentialType,
    credentialBody,
    credentialNumber,
  });

  journey.personas.push({
    userId: primaryUser.id,
    email: primaryUser.email,
    username: primaryUser.username,
    label: `${firstName} ${lastName} (Primary)`,
    roleKind: "primary",
    professionalRole: primaryUser.professionalRole ?? null,
  });


  if (
    params.journeyType === "chef_studio" &&
    params.startingPoint === "start_activated"
  ) {
    assertDevHarnessEnabled();
    assertDisposableEmail(primaryUser.email, "chef provisioning");

    journeys.set(journeyId, journey);

    const answers: OnboardingAnswers = {
      name: `Dev Test Chef ${journeyId}`,
      slug: `dev-chef-${journeyId}`,
      type: "chef",
      supports: ["Meals", "Desserts", "Beverages"],
      techniques: ["Grilling", "Roasting"],
      flavors: ["Herbs", "Garlic", "Citrus"],
      ingredients: ["Vegetables", "Herbs"],
      namingPattern: "technique-first",
      includeSauce: true,
      highHeat: false,
      sauceBuild: true,
      layering: true,
      tone: "chef",
      forbiddenWords: [],
    };

    await db.transaction(async tx => {
      const [chef] = await tx.insert(creators)
        .values({
          userId: primaryUser.id,
          slug: answers.slug,
          displayName: answers.name,
          creatorCategory: "chef_kitchen",
          type: "chef",
          source: "self_serve",
          tier: "self_serve",
          status: "active",
          studioLevel: "basic",
          isActive: true,
          isVisible: true,
          activatedAt: new Date(),
        })
        .returning();

      await tx.insert(creatorSystemConfigs).values({
        creatorId: chef.id,
        configJson: mapQuestionnaireToSystemConfig(answers),
        version: 1,
      });

      await tx.insert(creatorOnboardingSubmissions).values({
        creatorId: chef.id,
        answersJson: {
          ...answers,
          requestedProgram: "launch",
          simulatedDevJourney: journeyId,
        },
        source: "in_app",
      });
    });

    journey.simulatedStages.push(
      "chef_application",
      "chef_approval",
      "chef_studio_provisioned"
    );

    const customer = await createDisposableUser({
      journeyId,
      roleTag: "client",
      firstName: "Test",
      lastName: "Kitchen Customer",
      language: params.language,
      onboardingComplete: true,
      planLookupKey: "mpm_ultimate",
      billingState: "active",
      simulatedBilling: true,
    });

    journey.personas.push({
      userId: customer.id,
      email: customer.email,
      username: customer.username,
      label: "Chef Kitchen Customer",
      roleKind: "client",
      professionalRole: null,
    });

    journey.simulatedStages.push(
      "chef_customer_account_created"
    );
  }

  // Provision simulated Studio / Clinic / Business workspace when starting activated
  if (params.startingPoint === "start_activated") {
    if (params.journeyType === "trainer_studio" || params.journeyType === "physician_clinic") {
      const studio = await ensureDisposableStudio(primaryUser, params.journeyType === "physician_clinic" ? "clinic" : "studio");
      journey.studioId = studio.id;
    } else if (params.journeyType === "business_organization") {
      const biz = await ensureDisposableOrganization(primaryUser, `Dev Test Organization ${journeyId.toUpperCase()}`);
      journey.organizationId = biz.id;
    }
  }

  journeys.set(journeyId, journey);
  return { journey, primaryUser };
}

/**
 * Attaches a user who just registered via the real /api/auth/signup flow using a
 * `@mpm-dev-test.invalid` email to the active journey so Return/Reset/Persona controls track them.
 */
export async function attachRegisteredDisposableUser(
  journeyId: string,
  userId: string,
): Promise<DevTestJourney | null> {
  assertDevHarnessEnabled();
  const journey = journeys.get(journeyId);
  if (!journey) return null;
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || !isDisposableDevTestEmail(user.email)) return journey;

  if (!journey.personas.some((p) => p.userId === user.id)) {
    journey.personas.push({
      userId: user.id,
      email: user.email,
      username: user.username,
      label: `${user.firstName || user.username} (Registered)`,
      roleKind: "primary",
      professionalRole: user.professionalRole ?? null,
    });
  }
  return journey;
}

export async function skipOnboardingForDisposableUser(
  userId: string,
  journeyId?: string | null,
): Promise<typeof users.$inferSelect> {
  assertDevHarnessEnabled();
  const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!existing) throw new Error("User not found");
  assertDisposableEmail(existing.email, "skipOnboarding");

  const now = new Date();
  const [updated] = await db
    .update(users)
    .set({
      onboardingCompletedAt: existing.onboardingCompletedAt ?? now,
      dailyCalorieTarget: existing.dailyCalorieTarget ?? 2000,
      dailyProteinTarget: existing.dailyProteinTarget ?? 150,
      dailyCarbsTarget: existing.dailyCarbsTarget ?? 200,
      dailyFatTarget: existing.dailyFatTarget ?? 65,
    })
    .where(eq(users.id, userId))
    .returning();

  const resolvedJourneyId = journeyId ?? extractJourneyIdFromEmail(existing.email);
  addSimulatedStage(getJourneyById(resolvedJourneyId), "onboarding");
  return updated;
}

export async function setLanguageForDisposableUser(
  userId: string,
  language: "en" | "es",
  journeyId?: string | null,
): Promise<typeof users.$inferSelect> {
  assertDevHarnessEnabled();
  const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!existing) throw new Error("User not found");
  assertDisposableEmail(existing.email, "setLanguage");

  const [updated] = await db
    .update(users)
    .set({ preferredLanguage: language })
    .where(eq(users.id, userId))
    .returning();

  const resolvedJourneyId = journeyId ?? extractJourneyIdFromEmail(existing.email);
  const journey = getJourneyById(resolvedJourneyId);
  if (journey) journey.language = language;
  return updated;
}

export async function simulateSubscriptionForDisposableUser(params: {
  userId: string;
  lookupKey: PlanLookupKey;
  billingState: DevBillingState;
  journeyId?: string | null;
}): Promise<typeof users.$inferSelect> {
  assertDevHarnessEnabled();
  if (!ALLOWED_LOOKUP_KEYS.has(params.lookupKey)) {
    throw new Error(`Unsupported or non-canonical lookupKey: ${params.lookupKey}`);
  }

  const [existing] = await db.select().from(users).where(eq(users.id, params.userId)).limit(1);
  if (!existing) throw new Error("User not found");
  assertDisposableEmail(existing.email, "simulateSubscription");

  const now = new Date();
  const isInactiveState =
    params.billingState === "canceled" ||
    params.billingState === "payment_failed" ||
    params.billingState === "free";

  const effectiveLookupKey: PlanLookupKey = isInactiveState ? "mpm_free" : params.lookupKey;
  const tier = getTierForLookupKey(effectiveLookupKey);
  const entitlements = getEntitlementsForTier(tier);

  const isTrainerKey = params.lookupKey.startsWith("mpm_trainer_");
  const isPhysicianKey = params.lookupKey.startsWith("mpm_physician_");
  const isBusinessKey = params.lookupKey === "clinical_business_monthly";

  const subscriptionStatus =
    params.billingState === "canceled"
      ? "cancelled"
      : params.billingState === "payment_failed"
        ? "past_due"
        : params.billingState === "free"
          ? "inactive"
          : params.billingState;

  const trialEndsAt =
    params.billingState === "trialing"
      ? new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
      : null;

  const nextProfessionalRole = isTrainerKey
    ? "trainer"
    : isPhysicianKey
      ? "physician"
      : isBusinessKey
        ? existing.professionalRole ?? "business"
        : existing.professionalRole;

  const [updated] = await db
    .update(users)
    .set({
      plan: effectiveLookupKey === "mpm_free" ? "free" : tier,
      planLookupKey: effectiveLookupKey,
      personalPlanLookupKey: effectiveLookupKey,
      entitlements,
      subscriptionStatus,
      trialStartedAt: trialEndsAt ? now : null,
      trialEndsAt,
      trialSource: trialEndsAt ? "signup_trial" : null,
      isProCare: !isInactiveState && (isTrainerKey || isPhysicianKey) ? true : existing.isProCare,
      professionalRole: nextProfessionalRole,
    })
    .where(eq(users.id, params.userId))
    .returning();

  // Keep any owned disposable business or studio billing status synchronized
  const bizStatus: "active" | "cancelled" | "past_due" =
    params.billingState === "canceled"
      ? "cancelled"
      : params.billingState === "past_due" || params.billingState === "payment_failed"
        ? "past_due"
        : "active";

  await db
    .update(businesses)
    .set({ status: bizStatus, updatedAt: now })
    .where(eq(businesses.ownerUserId, params.userId));

  const ownedStudios = await db
    .select({ id: studios.id })
    .from(studios)
    .where(eq(studios.ownerUserId, params.userId));

  if (ownedStudios.length > 0) {
    await db
      .update(studioBilling)
      .set({
        status: subscriptionStatus,
        currentPeriodEnd: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        updatedAt: now,
      })
      .where(inArray(studioBilling.studioId, ownedStudios.map((s) => s.id)));
  }

  const resolvedJourneyId = params.journeyId ?? extractJourneyIdFromEmail(existing.email);
  addSimulatedStage(
    getJourneyById(resolvedJourneyId),
    `subscription:${params.lookupKey}:${params.billingState}`,
  );
  return updated;
}

export async function applyAcademyStageForDisposableUser(params: {
  userId: string;
  stage: DevAcademyStage;
  journeyId?: string | null;
}): Promise<{ stage: DevAcademyStage; certificatesIssued: string[] }> {
  assertDevHarnessEnabled();
  const [existing] = await db.select().from(users).where(eq(users.id, params.userId)).limit(1);
  if (!existing) throw new Error("User not found");
  assertDisposableEmail(existing.email, "applyAcademyStage");

  const now = new Date();
  const resolvedJourneyId = params.journeyId ?? extractJourneyIdFromEmail(existing.email);
  const journey = getJourneyById(resolvedJourneyId);

  if (params.stage === "reset") {
    await db.delete(certificationQuizAttempts).where(eq(certificationQuizAttempts.userId, params.userId));
    await db.delete(certificationModuleProgress).where(eq(certificationModuleProgress.userId, params.userId));
    await db.delete(userCertifications).where(eq(userCertifications.userId, params.userId));
    if (journey) {
      journey.simulatedStages = journey.simulatedStages.filter((s) => !s.startsWith("academy:"));
    }
    return { stage: "reset", certificatesIssued: [] };
  }

  const certificatesIssued: string[] = [];

  const upsertCert = async (certType: string, prefix: string) => {
    const certNumber = `${prefix}-DEV-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    await db
      .insert(userCertifications)
      .values({
        userId: params.userId,
        certificationType: certType,
        status: "completed",
        isCertificationTrack: true,
        certificateNumber: certNumber,
        completedAt: now,
      })
      .onConflictDoUpdate({
        target: [userCertifications.userId, userCertifications.certificationType],
        set: {
          status: "completed",
          isCertificationTrack: true,
          certificateNumber: certNumber,
          completedAt: now,
        },
      });
    certificatesIssued.push(`${certType}:${certNumber}`);
    void sendCertificationCompleteEmail({
      to: existing.email,
      userName: existing.firstName || existing.username,
      certType,
      certificateNumber: certNumber,
    }).catch(() => {});
  };

  const completeModules = async (certType: string, moduleIds: string[]) => {
    for (const moduleId of moduleIds) {
      await db
        .insert(certificationModuleProgress)
        .values({
          userId: params.userId,
          certificationType: certType,
          moduleId,
          status: "completed",
          score: 100,
          videoWatchedPct: 100,
          completedAt: now,
          lastViewedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            certificationModuleProgress.userId,
            certificationModuleProgress.certificationType,
            certificationModuleProgress.moduleId,
          ],
          set: {
            status: "completed",
            score: 100,
            videoWatchedPct: 100,
            completedAt: now,
            lastViewedAt: now,
          },
        });
    }
  };

  if (params.stage === "phase1" || params.stage === "phase2_specialist" || params.stage === "procare_training") {
    await completeModules("platform_mastery", PLATFORM_MASTERY_LESSON_IDS);
    await upsertCert("platform_mastery", "MPM-P1");
    addSimulatedStage(journey, "academy:phase1");
  }

  if (params.stage === "phase2_specialist" || params.stage === "procare_training") {
    await completeModules("marketing_coaching", MARKETING_COACHING_MODULE_IDS);
    await upsertCert("marketing_coaching", "MPM-P2");
    await upsertCert(SPECIALIST_CERTIFICATION_TYPE, "MPM-SPEC");
    addSimulatedStage(journey, "academy:phase2_specialist");
  }

  if (params.stage === "procare_training") {
    await upsertCert(PROCARE_CERTIFICATION_TYPE, "MPM-PRO");
    addSimulatedStage(journey, "academy:procare_training");
  }

  return { stage: params.stage, certificatesIssued };
}

export async function ensureDisposableStudio(
  owner: typeof users.$inferSelect,
  type: "studio" | "clinic",
): Promise<typeof studios.$inferSelect> {
  assertDevHarnessEnabled();
  assertDisposableEmail(owner.email, "ensureDisposableStudio");

  const [existing] = await db
    .select()
    .from(studios)
    .where(eq(studios.ownerUserId, owner.id))
    .limit(1);

  if (existing) {
    if (existing.type !== type || existing.verificationStatus !== "verified") {
      const [updated] = await db
        .update(studios)
        .set({
          type,
          verificationStatus: "verified",
          status: "active",
          updatedAt: new Date(),
        })
        .where(eq(studios.id, existing.id))
        .returning();
      return updated;
    }
    return existing;
  }

  const now = new Date();
  const [created] = await db
    .insert(studios)
    .values({
      ownerUserId: owner.id,
      type,
      name: type === "clinic" ? `Dev Test Clinic (${owner.username})` : `Dev Test Studio (${owner.username})`,
      contactEmail: owner.email,
      status: "active",
      verificationStatus: "verified",
      providerSource: "external",
    })
    .returning();

  await db
    .insert(studioBilling)
    .values({
      studioId: created.id,
      planCode: type === "clinic" ? "mpm_physician_50" : "mpm_trainer_10",
      status: "active",
      currentPeriodEnd: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
    })
    .onConflictDoNothing();

  return created;
}

export async function ensureDisposableOrganization(
  owner: typeof users.$inferSelect,
  name?: string,
): Promise<typeof businesses.$inferSelect> {
  assertDevHarnessEnabled();
  assertDisposableEmail(owner.email, "ensureDisposableOrganization");

  const [existing] = await db
    .select()
    .from(businesses)
    .where(eq(businesses.ownerUserId, owner.id))
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(businesses)
      .set({
        status: "active",
        commercialAccessMode: "paid",
        updatedAt: new Date(),
      })
      .where(eq(businesses.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(businesses)
    .values({
      name: name || `Dev Test Business (${owner.username})`,
      ownerUserId: owner.id,
      plan: "clinical_business_monthly",
      seatLimit: 10,
      status: "active",
      commercialAccessMode: "paid",
      commercialAccessStartedAt: new Date(),
    })
    .returning();

  await db
    .insert(businessMembers)
    .values({
      businessId: created.id,
      userId: owner.id,
      role: "owner",
      status: "active",
    })
    .onConflictDoNothing();

  return created;
}

export async function simulatePhysicianCredentialsForDisposableUser(
  userId: string,
  journeyId?: string | null,
): Promise<{ user: typeof users.$inferSelect; studio: typeof studios.$inferSelect }> {
  assertDevHarnessEnabled();
  const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!existing) throw new Error("User not found");
  assertDisposableEmail(existing.email, "simulatePhysicianCredentials");

  const [updated] = await db
    .update(users)
    .set({
      professionalRole: "physician",
      professionalCategory: "certified",
      isProCare: true,
      credentialType: "Physician (MD)",
      credentialBody: "State Medical Board (DEV Simulated)",
      credentialNumber: existing.credentialNumber || `DEV-MD-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
      credentialYear: "2020",
    })
    .where(eq(users.id, userId))
    .returning();

  const studio = await ensureDisposableStudio(updated, "clinic");
  const resolvedJourneyId = journeyId ?? extractJourneyIdFromEmail(existing.email);
  const journey = getJourneyById(resolvedJourneyId);
  if (journey) {
    journey.studioId = studio.id;
    addSimulatedStage(journey, "physician_credentials");
    const primaryPersona = journey.personas.find((p) => p.userId === userId);
    if (primaryPersona) primaryPersona.professionalRole = "physician";
  }

  return { user: updated, studio };
}

export async function createSimulatedClientForJourney(params: {
  journeyId: string;
  professionalUserId: string;
  clientName?: string;
}): Promise<{ clientUser: typeof users.$inferSelect; journey: DevTestJourney; studioId: string | null }> {
  assertDevHarnessEnabled();
  const journey = journeys.get(params.journeyId);
  if (!journey) throw new Error("Active test journey not found");

  const [pro] = await db.select().from(users).where(eq(users.id, params.professionalUserId)).limit(1);
  if (!pro) throw new Error("Professional test user not found");
  assertDisposableEmail(pro.email, "createSimulatedClient");

  const clientIndex = journey.personas.filter((p) => p.roleKind === "client").length + 1;
  const firstName = params.clientName?.trim() || `Simulated Client ${clientIndex}`;

  const clientUser = await createDisposableUser({
    journeyId: journey.journeyId,
    roleTag: `client${clientIndex}`,
    firstName,
    lastName: "Test",
    language: journey.language,
    onboardingComplete: true,
    planLookupKey: "mpm_premium",
    billingState: "active",
  });

  // Connect the simulated client to the professional's studio/clinic if one exists (or create one for trainer/physician)
  let studioId: string | null = journey.studioId;
  if (!studioId && (pro.professionalRole === "trainer" || pro.professionalRole === "physician")) {
    const studio = await ensureDisposableStudio(pro, pro.professionalRole === "physician" ? "clinic" : "studio");
    studioId = studio.id;
    journey.studioId = studio.id;
  }

  if (studioId) {
    await db
      .insert(studioMemberships)
      .values({
        studioId,
        clientUserId: clientUser.id,
        status: "active",
        workspace: pro.professionalRole === "physician" ? "clinician" : "trainer",
        joinedAt: new Date(),
      })
      .onConflictDoNothing();
  }

  journey.personas.push({
    userId: clientUser.id,
    email: clientUser.email,
    username: clientUser.username,
    label: `${firstName} (Client)`,
    roleKind: "client",
    professionalRole: null,
  });
  addSimulatedStage(journey, `simulated_client_${clientIndex}`);

  return { clientUser, journey, studioId };
}

/**
 * Cleanly erases ONLY the disposable `@mpm-dev-test.invalid` accounts and records
 * belonging to the specified journeyId. Real customer accounts are strictly protected.
 */
export async function resetDevTestJourney(journeyId: string): Promise<{
  deletedUserIds: string[];
  clearedEmails: number;
  clearedRewardful: number;
}> {
  assertDevHarnessEnabled();
  const journey = journeys.get(journeyId);

  // Also sweep any disposable user whose email matches devtest.<journeyId>.*@mpm-dev-test.invalid
  const prefixPattern = `devtest.${journeyId.toLowerCase()}.`;
  const allPersonaIds = new Set<string>(journey?.personas.map((p) => p.userId) ?? []);

  // Load candidate users from DB and strictly filter to disposable domain + matching journeyId.
  // Journeys are held in memory, so also find them by email after a server restart.
  const matches = [
    ...(allPersonaIds.size > 0 ? [inArray(users.id, Array.from(allPersonaIds))] : []),
    ...(/^[a-z0-9-]+$/i.test(journeyId) ? [like(users.email, `${prefixPattern}%`)] : []),
  ];
  const candidates = matches.length
    ? await db.select({ id: users.id, email: users.email }).from(users).where(or(...matches))
    : [];

  const verified = candidates.filter(row =>
    isDisposableDevTestEmail(row.email) && row.email.toLowerCase().startsWith(prefixPattern));
  const verifiedDisposableIds: string[] = verified.map(row => row.id);


  // Creator cleanup is restricted to previously verified
  // disposable account IDs from this journey.
  if (verifiedDisposableIds.length > 0) {
    await db.transaction(async tx => {
      const ownedChefs = await tx
        .select({ id: creators.id, slug: creators.slug })
        .from(creators)
        .where(inArray(creators.userId, verifiedDisposableIds))
        .for("update");

      if (!ownedChefs.length) return;

      const ids = ownedChefs.map(row => row.id);
      const slugs = ownedChefs.map(row => row.slug);
      const disposable = new Set(verifiedDisposableIds);

      const linked = await tx.select({ id: users.id })
        .from(users)
        .where(inArray(users.activeSystem, slugs));

      if (linked.some(row => !disposable.has(row.id))) {
        throw new Error(
          "Refused creator cleanup: unrelated account association"
        );
      }

      const collections = await tx
        .select({ id: chefSignatureCollections.id })
        .from(chefSignatureCollections)
        .where(inArray(chefSignatureCollections.creatorId, ids));

      const items = await tx
        .select({ id: chefSignatureItems.id })
        .from(chefSignatureItems)
        .where(inArray(chefSignatureItems.creatorId, ids));

      const collectionIds = collections.map(row => row.id);
      const itemIds = items.map(row => row.id);

      if (collectionIds.length || itemIds.length) {
        const links = await tx
          .select()
          .from(chefSignatureCollectionItems)
          .where(or(
            inArray(
              chefSignatureCollectionItems.collectionId,
              collectionIds
            ),
            inArray(
              chefSignatureCollectionItems.itemId,
              itemIds
            )
          ));

        const ownedCollections = new Set(collectionIds);
        const ownedItems = new Set(itemIds);

        if (links.some(link =>
          !ownedCollections.has(link.collectionId) ||
          !ownedItems.has(link.itemId)
        )) {
          throw new Error(
            "Refused creator cleanup: unrelated catalog association"
          );
        }

        if (collectionIds.length) {
          await tx.delete(chefSignatureCollectionItems)
            .where(inArray(
              chefSignatureCollectionItems.collectionId,
              collectionIds
            ));
        }
      }

      await tx.delete(chefSignatureImports)
        .where(inArray(chefSignatureImports.creatorId, ids));

      await tx.delete(chefSignatureItems)
        .where(inArray(chefSignatureItems.creatorId, ids));

      await tx.delete(chefSignatureCollections)
        .where(inArray(chefSignatureCollections.creatorId, ids));

      await tx.delete(creatorMeals)
        .where(inArray(creatorMeals.creatorId, ids));

      await tx.delete(creatorSystemConfigs)
        .where(inArray(creatorSystemConfigs.creatorId, ids));

      await tx.delete(creatorOnboardingSubmissions)
        .where(inArray(creatorOnboardingSubmissions.creatorId, ids));

      await tx.delete(creators)
        .where(inArray(creators.id, ids));
    });
  }

  const deletedUserIds: string[] = [];
  await withHarnessDeletionGrant(verified, async () => {
    // Clean up dependent disposable studios & businesses owned by these test accounts first
    if (verifiedDisposableIds.length > 0) {
      await db.delete(studioMemberships).where(inArray(studioMemberships.clientUserId, verifiedDisposableIds));
      await db.delete(studios).where(inArray(studios.ownerUserId, verifiedDisposableIds));
      await db.delete(businessMembers).where(inArray(businessMembers.userId, verifiedDisposableIds));
      await db.delete(businesses).where(inArray(businesses.ownerUserId, verifiedDisposableIds));
    }

    for (const uid of verifiedDisposableIds) {
      try {
        await eraseAccount(uid);
        deletedUserIds.push(uid);
      } catch {
        // Fallback direct delete ONLY after strict disposable email verification above
        await db.delete(users).where(eq(users.id, uid));
        deletedUserIds.push(uid);
      }
    }
  });

  const clearedEmails = clearDevEmails(journeyId);
  const clearedRewardful = clearSimulatedRewardfulForJourney(journeyId);
  journeys.delete(journeyId);

  return { deletedUserIds, clearedEmails, clearedRewardful };
}
