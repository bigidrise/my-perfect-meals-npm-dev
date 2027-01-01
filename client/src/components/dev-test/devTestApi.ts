import { apiRequest } from "@/lib/apiRequest";
import type { SupportedCountryCode } from "@shared/regionalConfig";
import { clearAuthToken, setAuthToken } from "@/lib/auth";
import { queryClient } from "@/lib/queryClient";
import i18n from "@/i18n";
import { storeLanguagePreference } from "@/i18n/languagePreference";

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
  simulatedStages: string[];
  personas: DevTestPersona[];
  organizationId: string | null;
  studioId: string | null;
  createdAt: string;
}

export interface DevSubscriptionOption {
  lookupKey: string;
  label: string;
  category: "consumer" | "trainer" | "physician" | "business";
}

export interface DevCapturedEmail {
  id: string;
  to: string[];
  from: string;
  subject: string;
  html: string;
  text: string;
  language: "en" | "es";
  workflow: string;
  links: Array<{ href: string; label: string }>;
  journeyId: string | null;
  capturedAt: string;
}

export interface DevTestStatusResponse {
  enabled: boolean;
  founder: { id: string; email: string; username: string };
  currentUser: {
    id: string;
    email: string;
    username: string;
    isDisposableTestUser: boolean;
    planLookupKey: string | null;
    subscriptionStatus: string | null;
    professionalRole: string | null;
    isProCare: boolean;
    onboardingCompletedAt: string | null;
    preferredLanguage: string;
    countryCode: SupportedCountryCode | null;
    measurementSystem: "auto" | "imperial" | "metric" | null;
    timezone: string | null;
  } | null;
  isActingAsDisposableUser: boolean;
  activeJourney: DevTestJourney | null;
  journeys: DevTestJourney[];
  subscriptionOptions: DevSubscriptionOption[];
  captureAllDevEmails: boolean;
  inboxCount: number;
}

export async function fetchDevTestStatus(): Promise<DevTestStatusResponse> {
  return apiRequest("/api/dev-test/status", { method: "GET" });
}

export async function startDevTestJourneyApi(payload: {
  journeyType: DevJourneyType;
  language: "en" | "es";
  startingPoint: DevStartingPoint;
}) {
  return apiRequest("/api/dev-test/journeys/start", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function returnToFounderAccountApi() {
  return apiRequest("/api/dev-test/return-to-account", { method: "POST" });
}

export async function skipOnboardingApi() {
  return apiRequest("/api/dev-test/skip-onboarding", { method: "POST" });
}

export async function setDevTestLanguageApi(language: "en" | "es") {
  return apiRequest("/api/dev-test/language", {
    method: "POST",
    body: JSON.stringify({ language }),
  });
}

export async function simulateSubscriptionApi(payload: {
  lookupKey: string;
  billingState: DevBillingState;
}) {
  return apiRequest("/api/dev-test/subscription/simulate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function setDevTestRegionApi(payload: {
  countryCode: SupportedCountryCode;
  measurementSystem: "auto" | "imperial" | "metric";
  timezone: string;
}) {
  return apiRequest("/api/dev-test/region", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function setDisposableClinicalAccessApi(clinicalUnlocked: boolean) {
  return apiRequest("/api/dev-test/access-mode", {
    method: "POST",
    body: JSON.stringify({ clinicalUnlocked }),
  });
}

export async function applyAcademyStageApi(stage: DevAcademyStage) {
  return apiRequest("/api/dev-test/academy/stage", {
    method: "POST",
    body: JSON.stringify({ stage }),
  });
}

export async function simulatePhysicianCredentialsApi() {
  return apiRequest("/api/dev-test/physician/verify-credentials", { method: "POST" });
}

export async function activateTestOrganizationApi(name?: string) {
  return apiRequest("/api/dev-test/organization/activate", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export async function createSimulatedClientApi(payload: {
  journeyId: string;
  clientName?: string;
}) {
  return apiRequest("/api/dev-test/personas/create-client", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function switchPersonaApi(userId: string) {
  return apiRequest("/api/dev-test/personas/switch", {
    method: "POST",
    body: JSON.stringify({ userId }),
  });
}

export async function resetDevTestJourneyApi(journeyId: string) {
  return apiRequest(`/api/dev-test/journeys/${encodeURIComponent(journeyId)}/reset`, {
    method: "POST",
  });
}

export async function fetchDevEmailsApi(params?: {
  language?: "all" | "en" | "es";
  workflow?: string;
}): Promise<{ ok: boolean; captureAllDevEmails: boolean; emails: DevCapturedEmail[] }> {
  const qs = new URLSearchParams();
  if (params?.language && params.language !== "all") qs.set("language", params.language);
  if (params?.workflow && params.workflow !== "all") qs.set("workflow", params.workflow);
  const query = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest(`/api/dev-test/emails${query}`, { method: "GET" });
}

export async function setDevEmailCaptureModeApi(captureAll: boolean) {
  return apiRequest("/api/dev-test/emails/capture-mode", {
    method: "POST",
    body: JSON.stringify({ captureAll }),
  });
}

export async function clearDevEmailsApi(journeyId?: string) {
  const query = journeyId ? `?journeyId=${encodeURIComponent(journeyId)}` : "";
  return apiRequest(`/api/dev-test/emails${query}`, { method: "DELETE" });
}

/**
 * Synchronizes localStorage auth token, language preference, and React Query cache
 * after switching to a disposable test user, signing out for registration, or returning
 * to the founder's real account, then reloads at the target route for clean state.
 */
export function applyDevSessionTransition(options: {
  authToken: string | null;
  language?: "en" | "es";
  landingRoute?: string;
}) {
  if (options.authToken) {
    setAuthToken(options.authToken);
  } else {
    clearAuthToken();
  }
  try {
    localStorage.removeItem("mpm_current_user");
    localStorage.removeItem("mpm_user_cache");
  } catch {
    // ignore storage errors
  }
  if (options.language) {
    storeLanguagePreference(options.language);
    void i18n.changeLanguage(options.language);
  }
  queryClient.clear();
  const target = options.landingRoute || "/dashboard";
  window.location.assign(target);
}
