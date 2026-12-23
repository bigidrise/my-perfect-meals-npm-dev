import type { SupportedCountryCode } from "@shared/regionalConfig";
import { detectedTimezone } from "@/lib/canonicalTimezones";
// client/src/lib/auth.ts
import type { AccountProfessionalRole, CanonicalPractitionerRole } from "@shared/professionalRoles";
import { apiUrl } from '@/lib/resolveApiBase';
import { Capacitor } from '@capacitor/core';
import { clearNutritionCache } from '../hooks/nutritionStateCache';
import { clearAllDashboardSnapshots } from './businessDashboardCache';
import { storeLanguagePreference, readLanguagePreference, isCustomerLanguage } from "@/i18n/languagePreference";

export type MealBuilderType = "weekly" | "diabetic" | "glp1" | "anti_inflammatory" | "beach_body" | "general_nutrition" | "performance_competition";

// APP STORE REVIEW: Demo credentials for Apple reviewers
// These are prefilled in the login form on native builds for convenience
// Reviewers still go through normal login flow (Apple-approved approach)
export const DEMO_CREDENTIALS = {
  email: "demo@myperfectmeals.com",
  password: "Demo2024!"
};

// Check if running on native platform (iOS/Android)
export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

// For video recording: Quick auto-login mode (set to false for App Store submission)
const AUTO_LOGIN_FOR_VIDEO = false;

const DEMO_USER: User = {
  id: "demo-ios-user",
  email: "demo@myperfectmeals.com",
  name: "Demo User",
  entitlements: ["pro", "all_features"],
  planLookupKey: "pro_monthly",
  isTester: true,
};

export function initNativeDemoMode(): boolean {
  if (!AUTO_LOGIN_FOR_VIDEO) return false;
  // Skip Capacitor check - auto-login for video recording on any platform
  
  console.log("📱 Demo mode: Auto-logging in demo user for video recording");
  
  setCachedUser(DEMO_USER);
  localStorage.setItem("userId", DEMO_USER.id);
  localStorage.setItem("isAuthenticated", "true");
  localStorage.setItem("mpm_auth_token", "demo-token-ios-preview");
  
  return true;
}

const AUTH_TOKEN_KEY = "mpm_auth_token";

export type UserRole = "admin" | "coach" | "client" | "trainer" | "physician";

export type AccessTier = "PAID_FULL" | "FREE";

export interface User {
  id: string;

  email: string;

  name?: string;

  username?: string;

  entitlements?: string[];

  planLookupKey?: string | null;
  personalPlanLookupKey?: string | null;
  personalSubscriptionStatus?: string | null;
  /** Server-resolved personal access; not a subscription or practitioner credential. */
  personalClinicalReconciliationEndsAt?: string | null;

  selectedMealBuilder?: MealBuilderType | null;

  isTester?: boolean;
  isSandbox?: boolean;
  isFounder?: boolean;

  accessTier?: AccessTier;

  profilePhotoUrl?: string | null;
  // Role-based access control

  role?: UserRole;

  isProCare?: boolean;

  activeBoard?: MealBuilderType | null;

  builderSwitchUnlimited?: boolean;
  // Onboarding completion - CRITICAL for enforcing onboarding gate

  onboardingCompletedAt?: string | null;
  /** Fresh server evidence of an existing macro profile; contains no measurements or targets. */
  hasSavedMacroProfile?: boolean;
  // Profile data from onboarding (used by Edit Profile)

  firstName?: string | null;

  lastName?: string | null;

  nickname?: string | null;

  timezone?: string | null;

  timezoneUpdatedAt?: string | null;

  age?: number | null;

  height?: number | null;

  weight?: number | null;

  activityLevel?: string | null;

  fitnessGoal?: string | null;

  allergies?: string[];

  dietaryRestrictions?: string[];
  // Onboarding V2 fields

  medicalConditions?: string[];

  healthConditions?: string[];

  preferredBuilder?: string | null;

  flavorPreference?: string | null;

  heatPreference?: string | null;

  sweetenerPreferences?: string[];

  palateSpiceTolerance?: string | null;

  palateSeasoningIntensity?: string | null;

  palateFlavorStyle?: string | null;

  avoidedFoods?: string[];

  alphaGalProfile?: {
    diagnosisStatus: "diagnosed" | "being_evaluated" | "no";
    dairyTolerance: "yes" | "no" | "unsure";
    gelatinRestriction: "yes" | "no" | "unsure";
    severeReactionHistory: "yes" | "no" | "unsure";
    profileComplete: boolean;
    activatedAt: string | null;
    updatedAt: string | null;
  } | null;

  hasAllergyPin?: boolean;
  // Macro targets (from DB — survive reinstall)

  dailyCalorieTarget?: number | null;

  dailyProteinTarget?: number | null;

  dailyCarbsTarget?: number | null;

  dailyStarchyCarbsTarget?: number | null;
  dailyFibrousCarbsTarget?: number | null;

  dailyFatTarget?: number | null;
  // Display preferences

  fontSizePreference?: "standard" | "large" | "xl";

  narrationSpeedPreference?: "0.75" | "1.0" | "1.25" | "1.5";
  // ProCare Professional fields

  professionalRole?: AccountProfessionalRole | null;
  /** Server-resolved restriction; never an authorization grant from client state. */
  operatingStatus?: "demo_only" | null;
  /** Server-issued Development presentation choice; never a clinical entitlement. */
  developmentPhysicianStudioInterface?: "original";

  professionalCategory?: "certified" | "experienced" | "non_certified" | null;

  credentialType?: string | null;

  credentialBody?: string | null;

  credentialNumber?: string | null;

  credentialYear?: string | null;

  attestationText?: string | null;

  procareEntryPath?: string | null;

  attestedAt?: string | null;

  procareTrainingCompleted?: boolean;

  phase2GateEnabled?: boolean;

  /** Server-computed: user holds an active ProCare subscription (not inferred from cert). */
  proCareEligible?: boolean;

  /** Server-computed: user holds Pro or higher subscription (affiliate/monetization gate). */
  monetizationEligible?: boolean;

  studioMembership?: {
    studioId: string;
    studioName: string | null;
    studioType: string | null;
    membershipId: string;
    ownerUserId: string | null;
    status?: string;
    assignedBuilder?: string | null;

  } | null;
  /** Purpose-limited cache flag; the membership object itself is never persisted. */
  hasStudioMembership?: boolean;

  goalType?: "lose" | "maintain" | "gain" | null;

  goalTarget?: string | null;

  goalTimelineWeeks?: number | null;

  goalStartDate?: string | null;
  // Professional availability fields

  availabilityStatus?: "available" | "busy" | "away" | "offline" | null;

  backAt?: string | null;
  // Oncology support onboarding intent (NOT a clinical protocol toggle)

  oncologySupportIntent?: "own_provider" | "request_support" | "self_directed" | null;
  // Self-selected specialty health protocol (edit profile page)

  specialtyCondition?: string | null;

  specialtyConditions?: string[];
  // Thyroid subtype — "hypothyroid" | "hyperthyroid" | "hashimotos"

  thyroidType?: "hypothyroid" | "hyperthyroid" | "hashimotos" | null;
  // Thyroid Support — medication name if disclosed (e.g. "Levothyroxine")

  thyroidMedication?: string | null;
  // Physician-set oncology context (Protocol Ownership Model)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any

  oncologySupportContext?: any | null;
  // Creator Studio

  activeSystem?: string | null;

  isCreator?: boolean;

  creatorDisplayName?: string | null;
  // Starch preferences — persisted via PATCH /api/prescription/starch-preferences

  defaultStarchMealsPerDay?: number | null;

  starchDistributionStrategy?: "even" | "workout" | "morning" | "evening" | "ai" | null;
  // Clinical Context Screening — self-reported medication/hormone gate

  clinicalContextResponse?: "yes" | "no" | "unsure" | null;

  clinicalContextCategories?: string[] | null;
  /** Conditions inferred from clinical laboratory results by the server. */
  labDrivenConditions?: string[];
  /** True when a physician owns the user's active clinical protocol. */
  physicianLocked?: boolean;
  // Culture Intelligence

  cuisinePreference?: string | null;

  cuisineIntensity?: string | null;
  // Admin access

  isAdmin?: boolean;
  // International / Metric Support

  measurementSystem?: "auto" | "imperial" | "metric";

  countryCode?: SupportedCountryCode;
  // Language Preference

  preferredLanguage?: string;
  // Pregnancy Support

  pregnancyStage?: string | null;

  pregnancyDueDate?: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any

  pregnancySupportContext?: any | null;
  // Performance Nutrition Protocol
  // eslint-disable-next-line @typescript-eslint/no-explicit-any

  performanceContext?: any | null;

  competitionPrepContext?: any | null;

  activeProtocolTrack?: "athletic" | "competition" | null;

  weeklyTrainingSchedule?: any | null;
  performanceModeEnabled?: boolean;

  performanceProtocolConfig?: any | null;
  // Multi-factor authentication

  mfaEnabled?: boolean;
  // Trial access window
  trialEndsAt?: string | null;
  /** ISO timestamp when the trial began */
  trialStartedAt?: string | null;
  /** standard_signup | admin_grant | clinic_grant | promotion | pilot_program | client_access */
  trialSource?: string | null;
  /** Reporting category for pre-registered 30-day access */
  trialAccessType?: "pilot" | "client" | null;
  /** True when trialEndsAt is in the future and no paid plan is active */
  isTrialActive?: boolean;
  /** Server-computed days remaining (0 when expired or not in trial) */
  daysRemaining?: number;
  /** The tier the trial grants (e.g. 'ultimate') — null when not in trial */
  trialTier?: string | null;
  // Business sponsorship (populated from effectiveAccess per-request)

  sponsoredByBusinessId?: string | null;

  sponsoredByBusinessName?: string | null;

  recentlyRemovedFromBusiness?: {
    businessId: string;
    businessName: string;
    removedAt: string;
  } | null;
  // Client invitation access — populated when this user accepted a client invitation
  activeClientAccess?: {
    programName: string | null;
    businessName: string;
    inviterName: string | null;
    trialDays: number | null;
    acceptedAt: string;
  } | null;
}

/**
 * The only user data permitted in persistent browser storage. The full profile
 * remains in React memory after refresh; this cache only restores auth/access
 * and onboarding routing while that refresh is in progress.
 */
export interface CachedUser {
  id: string;
  email: string;
  entitlements?: string[];
  planLookupKey?: string | null;
  selectedMealBuilder?: MealBuilderType | null;
  isTester?: boolean;
  isSandbox?: boolean;
  accessTier?: AccessTier;
  role?: UserRole;
  isProCare?: boolean;
  activeBoard?: MealBuilderType | null;
  builderSwitchUnlimited?: boolean;
  onboardingCompletedAt?: string | null;
  professionalRole?: User["professionalRole"];
  operatingStatus?: User["operatingStatus"];
  procareTrainingCompleted?: boolean;
  phase2GateEnabled?: boolean;
  proCareEligible?: boolean;
  monetizationEligible?: boolean;
  isAdmin?: boolean;
  mfaEnabled?: boolean;
  trialEndsAt?: string | null;
  isTrialActive?: boolean;
  daysRemaining?: number;
  trialTier?: string | null;
  hasStudioMembership?: boolean;
}

/** Return a minimized, persistence-safe representation of a user. */
export function toCachedUser(user: User): CachedUser {
  const {
    id, email, entitlements, planLookupKey, selectedMealBuilder,
    isTester, isSandbox, accessTier, role, isProCare, activeBoard,
    builderSwitchUnlimited, onboardingCompletedAt, professionalRole, operatingStatus,
    procareTrainingCompleted, phase2GateEnabled, proCareEligible,
    monetizationEligible, isAdmin, mfaEnabled, trialEndsAt, isTrialActive,
    daysRemaining, trialTier,
  } = user;
  return {
    id, email, entitlements, planLookupKey, selectedMealBuilder,
    isTester, isSandbox, accessTier, role, isProCare, activeBoard,
    builderSwitchUnlimited, onboardingCompletedAt, professionalRole, operatingStatus,
    procareTrainingCompleted, phase2GateEnabled, proCareEligible,
    monetizationEligible, isAdmin, mfaEnabled, trialEndsAt, isTrialActive,
    daysRemaining, trialTier,
    hasStudioMembership: user.hasStudioMembership ?? Boolean(user.studioMembership),
  };
}

/** Persist only the routing/access cache, never the full profile. */
export function setCachedUser(user: User): void {
  localStorage.setItem("mpm_current_user", JSON.stringify(toCachedUser(user)));
}

export function getAuthToken(): string | null {
  return localStorage.getItem(AUTH_TOKEN_KEY);
}

export function setAuthToken(token: string): void {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
}

export function clearAuthToken(): void {
  localStorage.removeItem(AUTH_TOKEN_KEY);
}

export function getAuthHeaders(): Record<string, string> {
  // Browser requests are authenticated by the httpOnly session cookie.  The
  // local-storage token is a native-app credential only; sending it from a
  // browser lets an expired token mask an otherwise valid cookie session.
  if (!isNativePlatform()) return {};
  const token = getAuthToken();
  return token ? { "x-auth-token": token } : {};
}

// API-based authentication with database persistence
export interface ProCareSignupData {
  professionalRole: CanonicalPractitionerRole;
  professionalCategory: "certified" | "experienced" | "non_certified";
  credentialType?: string;
  credentialBody?: string;
  credentialNumber?: string;
  credentialYear?: string;
  attestationText: string;
  attestedAt: string;
  procareEntryPath: string;
}

export function getProCareSignupData(): ProCareSignupData | null {
  const role = localStorage.getItem("procare_role") as ProCareSignupData["professionalRole"] | null;
  const category = localStorage.getItem("procare_category") as ProCareSignupData["professionalCategory"] | null;
  const entryPath = localStorage.getItem("procare_entry_path");

  if (!role || !category || !entryPath) return null;

  return {
    professionalRole: role,
    professionalCategory: category,
    credentialType: localStorage.getItem("procare_credential_type") || undefined,
    credentialBody: localStorage.getItem("procare_credential_body") || undefined,
    credentialNumber: localStorage.getItem("procare_credential_number") || undefined,
    credentialYear: localStorage.getItem("procare_credential_year") || undefined,
    attestationText: "Professional request information only; no legal acceptance recorded.",
    attestedAt: "",
    procareEntryPath: entryPath,
  };
}

export function clearProCareSignupData() {
  const keys = [
    "procare_role", "procare_category", "procare_credential_type", "procare_credential_body",
    "procare_credential_number", "procare_credential_year", "procare_attestation_text",
    "procare_attestation_version", "procare_attested_at", "procare_entry_path",
  ];
  keys.forEach((k) => localStorage.removeItem(k));
}

export async function upgradeToProCare(procareData: ProCareSignupData): Promise<any> {
  const res = await fetch(apiUrl("/api/auth/upgrade-to-procare"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ procare: procareData }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Failed to upgrade account");
  }
  return res.json();
}

export async function signUp(
  email: string,
  password: string,
  procareData?: ProCareSignupData | null,
  businessAccount?: boolean,
  signupSource?: string | null,
  inviteToken?: string | null,
  pilotAuthorizationToken?: string | null,
  clinicPilotToken?: string | null,
  businessOfferToken?: string | null,
): Promise<User> {
  if (password.length < 6) {
    throw new Error("Password must be at least 6 characters");
  }

  // CRITICAL: Clear ANY existing auth state before signup to prevent identity leakage
  // This prevents iOS Keychain token reuse from causing cross-account data sharing
  console.log("🔐 [Signup] Clearing all existing auth state before creating new account");
  clearAuthToken();
  localStorage.removeItem("mpm_current_user");
  localStorage.removeItem("userId");
  localStorage.removeItem("isAuthenticated");
  localStorage.removeItem("coachMode");
  localStorage.removeItem("onboardingCompleted");
  localStorage.removeItem("completedProfile");
  localStorage.removeItem("onboardingData");
  localStorage.removeItem("selectedBuilder");

  const savedPreference = readLanguagePreference();
  const preferredLanguage = savedPreference === "auto" || isCustomerLanguage(savedPreference) ? savedPreference : "en";

  try {
    const response = await fetch(apiUrl("/api/auth/signup"), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        preferredLanguage,
        timezone: detectedTimezone(),
        ...(procareData ? { procare: procareData } : {}),
        ...(businessAccount ? { businessAccount: true } : {}),
        ...(signupSource ? { signupSource } : {}),
        ...(inviteToken ? { inviteToken } : {}),
        ...(pilotAuthorizationToken ? { pilotAuthorizationToken } : {}),
        ...(clinicPilotToken ? { clinicPilotToken } : {}),
        ...(businessOfferToken ? { businessOfferToken } : {}),
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to create account");
    }

    const userData = await response.json();
    
    // Bearer credentials are for native builds only. Browser authentication is
    // established by the session cookie returned by this request.
    if (isNativePlatform() && userData.authToken) {
      setAuthToken(userData.authToken);
    } else if (!isNativePlatform()) {
      clearAuthToken();
    }
    
    const user: User = {
      id: userData.id,
      email: userData.email,
      name: userData.username,
      preferredLanguage: userData.preferredLanguage ?? preferredLanguage,
      timezone: userData.timezone ?? null,
      timezoneUpdatedAt: userData.timezoneUpdatedAt ?? null,
      // New accounts have NO onboarding completion
      onboardingCompletedAt: null,
    };

    // Cache only auth and routing fields; the full profile stays in memory.
    setCachedUser(user);
    localStorage.setItem("userId", user.id);
    localStorage.setItem("isAuthenticated", "true");

    console.log("✅ NEW user created and saved");

    return user;
  } catch (error: any) {
    console.error("Signup failed:", error);
    throw error;
  }
}

export async function login(
  email: string,
  password: string
): Promise<User | { mfaRequired: true } | { mfaEnrollmentRequired: true }> {
  try {
    const response = await fetch(apiUrl("/api/auth/login"), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    if (!response.ok) {
      const error = await response.json();
      if (
        response.status === 403 &&
        error.code === "MFA_ENROLLMENT_REQUIRED" &&
        error.mfaEnrollmentRequired === true
      ) {
        return { mfaEnrollmentRequired: true };
      }
      throw new Error(error.error || "Failed to login");
    }

    const userData = await response.json();

    // MFA gate — server has stored pendingMfaUserId in session
    if (userData.mfaRequired === true) {
      return { mfaRequired: true };
    }

    // Bearer credentials are for native builds only. Browser authentication is
    // established by the session cookie returned by this request.
    if (isNativePlatform() && userData.authToken) {
      setAuthToken(userData.authToken);
    } else if (!isNativePlatform()) {
      clearAuthToken();
    }

    const user: User = {
      id: userData.id,
      email: userData.email,
      name: userData.username,
      isProCare: userData.isProCare || false,
      professionalRole: userData.professionalRole || null,
      role: userData.role || "client",
      selectedMealBuilder: userData.selectedMealBuilder || null,
      activeBoard: userData.activeBoard || null,
      onboardingCompletedAt: userData.onboardingCompletedAt || null,
      studioMembership: userData.studioMembership || null,
      mfaEnabled: userData.mfaEnabled || false,
    };

    setCachedUser(user);
    localStorage.setItem("userId", user.id);
    localStorage.setItem("isAuthenticated", "true");

    // Apple Review mode: when the reviewer logs in with the demo account,
    // flag the session so the app bypasses paywalls and gating for review.
    if (email.toLowerCase().trim() === "demo@myperfectmeals.com") {
      localStorage.setItem("appleReviewFullAccess", "true");
      console.log("🍎 [Auth] Apple review mode enabled");
    } else {
      localStorage.removeItem("appleReviewFullAccess");
    }

    console.log("✅ User logged in");

    return user;
  } catch (error: any) {
    console.error("Login failed:", error);
    throw error;
  }
}

/**
 * Complete an MFA challenge after login.
 * The session must have pendingMfaUserId set (done by the login endpoint).
 */
export async function completeMfaChallenge(
  code: string,
  isBackup = false
): Promise<User> {
  const endpoint = isBackup
    ? "/api/auth/mfa/challenge/backup"
    : "/api/auth/mfa/challenge";

  const response = await fetch(apiUrl(endpoint), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "MFA verification failed");
  }

  const userData = await response.json();

  if (isNativePlatform() && userData.authToken) {
    setAuthToken(userData.authToken);
  } else if (!isNativePlatform()) {
    clearAuthToken();
  }

  const user: User = {
    id: userData.id,
    email: userData.email,
    name: userData.username,
    isProCare: userData.isProCare || false,
    professionalRole: userData.professionalRole || null,
    role: userData.role || "client",
    selectedMealBuilder: userData.selectedMealBuilder || null,
    activeBoard: userData.activeBoard || null,
    onboardingCompletedAt: userData.onboardingCompletedAt || null,
    studioMembership: userData.studioMembership || null,
    mfaEnabled: userData.mfaEnabled || false,
  };

  setCachedUser(user);
  localStorage.setItem("userId", user.id);
  localStorage.setItem("isAuthenticated", "true");

  return user;
}

export function logout(): void {
  storeLanguagePreference("auto");
  // Fire-and-forget server-side token invalidation. The token is cleared from
  // localStorage immediately below regardless of whether the server call succeeds,
  // so logout is instant from the user's perspective.
  fetch(apiUrl("/api/auth/logout"), {
    method: "POST",
    credentials: "include",
    headers: getAuthHeaders(),
  }).catch(() => {});

  clearAuthToken();
  localStorage.removeItem("mpm_current_user");
  localStorage.removeItem("userId");
  localStorage.removeItem("isAuthenticated");
  localStorage.removeItem("coachMode");
  localStorage.removeItem("mpm.hasSeenWelcome");
  clearNutritionCache();
  clearAllDashboardSnapshots();
}

export function getCurrentUser(): User | null {
  const userStr = localStorage.getItem("mpm_current_user");
  if (!userStr) return null;

  // Rewrite caches created by older app versions so sensitive profile fields
  // are removed as soon as an authenticated session is restored.
  const cachedUser = toCachedUser(JSON.parse(userStr) as User);
  setCachedUser(cachedUser);
  return cachedUser;
}
