/** @jest-environment jsdom */
import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import i18n from "@/i18n";
import AcademyHome from "@/pages/academy/AcademyHome";
import AffiliateProgramOverview from "@/pages/AffiliateProgramOverview";
import AffiliateDashboard from "@/pages/AffiliateDashboard";
import { OFFICIAL_YOUTUBE_CHANNEL_URL } from "@/lib/tutorialVideoRegistry";

let mockLocationPath = "/academy";
let mockSearch = "";
const mockSetLocation = jest.fn();
jest.mock("wouter", () => ({
  useLocation: () => [mockLocationPath, mockSetLocation],
  useSearch: () => mockSearch,
}));

let mockAuthState: { user: any; loading: boolean } = {
  user: {
    id: "user-pro",
    role: "user",
    planLookupKey: "mpm_pro",
    hasActiveSubscription: true,
    subscriptionStatus: "active",
  },
  loading: false,
};
jest.mock("@/contexts/AuthContext", () => ({
  useAuth: () => mockAuthState,
}));

const mockApiRequest = jest.fn();
jest.mock("@/lib/queryClient", () => ({
  apiRequest: (...args: any[]) => mockApiRequest(...args),
}));

jest.mock("@/lib/developmentAuthRoutes", () => ({
  IS_DEVELOPMENT: true,
}));

jest.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: jest.fn() }),
}));

function makeProgression(overrides: Partial<any> = {}) {
  return {
    phase1: { complete: false, completed: 0, total: 9 },
    phase2: { complete: false, completed: 0, total: 6 },
    specialist: { eligible: false, complete: false },
    proCare: { eligible: false, complete: false },
    summary: { coreComplete: false },
    nextStep: {
      route: "/academy/platform-mastery/lesson/lesson-01",
      label: "Start Platform Mastery",
    },
    ...overrides,
  };
}

describe("Task 3A — Academy-to-Affiliate Continuity & Dashboard Scope Navigation", () => {
  beforeEach(async () => {
    mockLocationPath = "/academy";
    mockSearch = "";
    mockSetLocation.mockClear();
    mockApiRequest.mockReset();
    mockAuthState = {
      user: {
        id: "user-pro",
        role: "user",
        planLookupKey: "mpm_pro",
        hasActiveSubscription: true,
        subscriptionStatus: "active",
      },
      loading: false,
    };
    await act(async () => {
      await i18n.changeLanguage("en");
    });
  });

  afterAll(async () => {
    await act(async () => {
      await i18n.changeLanguage("en");
    });
  });

  describe("1. AcademyHome — Learning Mode, accurate counts, and Affiliate handoff", () => {
    test("Customer Learning Mode shows accurate 9 lessons and 6 modules without affiliate handoff", async () => {
      mockApiRequest.mockImplementation((url: string) => {
        if (url.includes("/api/academy/platform-mastery/status")) {
          return Promise.resolve({
            enrolled: true,
            isCertificationTrack: false,
            certStatus: "not_started",
            progress: {},
            certificateNumber: null,
          });
        }
        if (url.includes("/api/certifications/academy-progression")) {
          return Promise.resolve(makeProgression());
        }
        if (url.includes("/api/affiliate/account")) {
          return Promise.resolve({ account: null });
        }
        return Promise.resolve({});
      });

      render(<AcademyHome />);

      await waitFor(() => {
        expect(screen.getByText(/0\/9 lessons/i)).toBeTruthy();
      });
      expect(screen.getByText(/9 lessons · Workflow exercises · Quiz/i)).toBeTruthy();
      expect(screen.getByText(/6 modules · Coaching philosophy · Quiz/i)).toBeTruthy();
      expect(screen.queryByTestId("academy-affiliate-handoff")).toBeNull();
    });

    test("Enrolled affiliate sees Phase 1 -> Phase 2 -> Specialist Activation handoff without auto-activating", async () => {
      // Phase 1 incomplete
      mockApiRequest.mockImplementation((url: string) => {
        if (url.includes("/api/academy/platform-mastery/status")) {
          return Promise.resolve({
            enrolled: true,
            isCertificationTrack: true,
            certStatus: "in_progress",
            progress: { "lesson-01": { status: "completed", score: 100 } },
            certificateNumber: null,
          });
        }
        if (url.includes("/api/certifications/academy-progression")) {
          return Promise.resolve(makeProgression({ phase1: { complete: false, completed: 1, total: 9 } }));
        }
        if (url.includes("/api/affiliate/account")) {
          return Promise.resolve({ account: { affiliateTrack: "social_affiliate", isActive: false } });
        }
        return Promise.resolve({});
      });

      const { unmount } = render(<AcademyHome />);
      await waitFor(() => {
        expect(screen.getByText(/Step 1 of 2: Complete Platform Mastery/i)).toBeTruthy();
      });
      fireEvent.click(screen.getByRole("button", { name: /Continue Platform Mastery/i }));
      expect(mockSetLocation).toHaveBeenCalledWith("/academy/platform-mastery/lesson/lesson-02");
      unmount();

      // Phase 1 complete, Phase 2 incomplete
      mockSetLocation.mockClear();
      mockApiRequest.mockImplementation((url: string) => {
        if (url.includes("/api/academy/platform-mastery/status")) {
          const progress: Record<string, any> = {};
          for (let i = 1; i <= 9; i++) progress[`lesson-0${i}`] = { status: "completed", score: 90 };
          return Promise.resolve({
            enrolled: true,
            isCertificationTrack: true,
            certStatus: "certified",
            progress,
            certificateNumber: "PM-1",
          });
        }
        if (url.includes("/api/certifications/academy-progression")) {
          return Promise.resolve(
            makeProgression({
              phase1: { complete: true, completed: 9, total: 9 },
              phase2: { complete: false, completed: 2, total: 6 },
            }),
          );
        }
        if (url.includes("/api/affiliate/account")) {
          return Promise.resolve({ account: { affiliateTrack: "social_affiliate", isActive: false } });
        }
        return Promise.resolve({});
      });

      const r2 = render(<AcademyHome />);
      await waitFor(() => {
        expect(screen.getByText(/Step 2 of 2: Complete Marketing & Coaching/i)).toBeTruthy();
      });
      fireEvent.click(screen.getByRole("button", { name: /Continue Marketing & Coaching/i }));
      expect(mockSetLocation).toHaveBeenCalledWith("/business-center/affiliate/marketing/certification");
      r2.unmount();

      // Specialist complete (both phases verified) + ProCare eligible professional preserved
      mockSetLocation.mockClear();
      mockApiRequest.mockImplementation((url: string) => {
        if (url.includes("/api/academy/platform-mastery/status")) {
          const progress: Record<string, any> = {};
          for (let i = 1; i <= 9; i++) progress[`lesson-0${i}`] = { status: "completed", score: 95 };
          return Promise.resolve({
            enrolled: true,
            isCertificationTrack: true,
            certStatus: "certified",
            progress,
            certificateNumber: "PM-1",
          });
        }
        if (url.includes("/api/certifications/academy-progression")) {
          return Promise.resolve(
            makeProgression({
              phase1: { complete: true, completed: 9, total: 9 },
              phase2: { complete: true, completed: 6, total: 6 },
              specialist: { eligible: true, complete: true },
              proCare: { eligible: true, complete: false },
              summary: { coreComplete: true },
              nextStep: { route: "/certifications/procare_certification", label: "Continue to ProCare Certification" },
            }),
          );
        }
        if (url.includes("/api/affiliate/account")) {
          return Promise.resolve({ account: { affiliateTrack: "social_affiliate", isActive: false } });
        }
        return Promise.resolve({});
      });

      render(<AcademyHome />);
      await waitFor(() => {
        expect(screen.getByText(/Ready for Affiliate Activation/i)).toBeTruthy();
      });
      // ProCare optional pathway remains available for eligible professionals
      expect(screen.getByRole("button", { name: /Continue to ProCare Certification/i })).toBeTruthy();
      // Never calls /api/affiliate/personal/activate automatically
      expect(mockApiRequest).not.toHaveBeenCalledWith(
        "/api/affiliate/personal/activate",
        expect.anything(),
      );
      fireEvent.click(screen.getByRole("button", { name: /Continue to Affiliate Activation/i }));
      expect(mockSetLocation).toHaveBeenCalledWith("/business-center/affiliate");
    });
  });

  describe("2. AffiliateProgramOverview — 7 verified milestones, Free/Essential upgrade, Pro/Clinical activation & EN/ES", () => {
    test("Free and Essential users see Upgrade to Pro pathway and independent-affiliate note", async () => {
      mockLocationPath = "/business-center/affiliate";
      mockAuthState = {
        user: { id: "user-essential", role: "user", planLookupKey: "mpm_essential", hasActiveSubscription: true },
        loading: false,
      };
      mockApiRequest.mockResolvedValue({ account: { scope: "personal", academyProgression: makeProgression() } });

      render(<AffiliateProgramOverview />);
      await waitFor(() => {
        expect(screen.getByTestId("affiliate-progress-panel")).toBeTruthy();
      });

      expect(screen.getByText("Upgrade to Pro Required")).toBeTruthy();
      expect(screen.getByRole("button", { name: /Upgrade to Pro to Continue/i })).toBeTruthy();
      expect(
        screen.getByText("Independent affiliates do not need ProCare or an Organization subscription."),
      ).toBeTruthy();
      expect(screen.getByRole("link", { name: /Watch Official Video Tutorials/i }).getAttribute("href")).toBe(
        OFFICIAL_YOUTUBE_CHANNEL_URL,
      );
    });

    test("Clinical subscriber with active personal affiliate opens dashboard with ?scope=personal&from=affiliate and renders ES", async () => {
      mockLocationPath = "/business-center/affiliate";
      mockAuthState = {
        user: {
          id: "user-clinical",
          role: "user",
          planLookupKey: "mpm_ultimate",
          hasActiveSubscription: true,
          subscriptionStatus: "active",
        },
        loading: false,
      };
      mockApiRequest.mockResolvedValue({
        account: {
          scope: "personal",
          affiliateTrack: "social_affiliate",
          isActive: true,
          activatedAt: "2026-12-01T00:00:00Z",
          hasLinkedRewardful: true,
          academyProgression: makeProgression({
            phase1: { complete: true, completed: 9, total: 9 },
            phase2: { complete: true, completed: 6, total: 6 },
            specialist: { eligible: true, complete: true },
            summary: { coreComplete: true },
          }),
        },
      });

      const { rerender } = render(<AffiliateProgramOverview />);
      await waitFor(() => {
        expect(screen.getByText("Eligible (Pro+)")).toBeTruthy();
      });
      expect(screen.getByText("Available")).toBeTruthy();

      fireEvent.click(screen.getAllByRole("button", { name: /Open Affiliate Dashboard/i })[0]);
      expect(mockSetLocation).toHaveBeenCalledWith(
        "/business-center/affiliate/dashboard?scope=personal&from=affiliate",
      );

      await act(async () => {
        await i18n.changeLanguage("es");
      });
      rerender(<AffiliateProgramOverview />);
      expect(screen.getByText("Tu Progreso de Afiliado y Creador")).toBeTruthy();
      expect(screen.getByText("Estándares de Marca y Educación en Video")).toBeTruthy();
    });
  });

  describe("3. AffiliateDashboard — Personal, Organization, and Dual-Relationship scope navigation", () => {
    const personalAccount = {
      scope: "personal",
      affiliateTrack: "social_affiliate",
      requiredPhases: "phase_1_and_2",
      phase1CompletedAt: "2026-11-01T00:00:00Z",
      phase2CompletedAt: "2026-11-02T00:00:00Z",
      rewardfulState: "active",
      rewardfulReferralUrl: "https://mpm.ref/personal",
      rewardfulReferralToken: "personal123",
      rewardfulCampaignId: "camp-30",
      activatedAt: "2026-11-03T00:00:00Z",
      isActive: true,
      hasLinkedRewardful: true,
      organizationRole: "owner",
      organizationRelationshipType: "internal_staff",
      canManage: true,
    };

    const orgAccount = {
      ...personalAccount,
      scope: "organization",
      affiliateTrack: "business_affiliate",
      rewardfulReferralUrl: "https://mpm.ref/org",
      rewardfulReferralToken: "org456",
    };

    test("Personal scope queries ?scope=personal and Back returns to /business-center/affiliate", async () => {
      mockLocationPath = "/business-center/affiliate/dashboard";
      mockSearch = "?scope=personal&from=affiliate";
      mockApiRequest.mockImplementation((url: string) => {
        if (url === "/api/affiliate/dashboard?scope=personal") return Promise.resolve(personalAccount);
        if (url === "/api/affiliate/account?scope=personal") return Promise.resolve({ account: personalAccount });
        if (url === "/api/affiliate/account?scope=organization") return Promise.resolve({ account: personalAccount });
        if (url.startsWith("/api/affiliate/rewardful-status")) return Promise.resolve({ emailConfirmed: true, signedIn: true, state: "active", portalUrl: "" });
        return Promise.resolve(null);
      });

      render(<AffiliateDashboard />);
      await waitFor(() => {
        expect(screen.getAllByRole("button", { name: /Affiliate & Creator Program/i }).length).toBeGreaterThan(0);
      });
      expect(mockApiRequest).toHaveBeenCalledWith("/api/affiliate/dashboard?scope=personal");
      // Single-relationship personal affiliate does not show dual-scope switcher
      expect(screen.queryByTestId("affiliate-scope-switcher")).toBeNull();

      fireEvent.click(screen.getAllByRole("button", { name: /Affiliate & Creator Program/i })[0]);
      expect(mockSetLocation).toHaveBeenCalledWith("/business-center/affiliate");
    });

    test("Dual-relationship user sees Scope Switcher and can switch between Personal Affiliate and Organization Revenue", async () => {
      mockLocationPath = "/business-center/affiliate/dashboard";
      mockSearch = "?scope=organization";
      mockApiRequest.mockImplementation((url: string) => {
        if (url === "/api/affiliate/dashboard") return Promise.resolve(orgAccount);
        if (url === "/api/affiliate/dashboard?scope=personal") return Promise.resolve(personalAccount);
        if (url === "/api/affiliate/account?scope=personal") return Promise.resolve({ account: personalAccount });
        if (url === "/api/affiliate/account?scope=organization") return Promise.resolve({ account: orgAccount });
        if (url.startsWith("/api/affiliate/rewardful-status")) return Promise.resolve({ emailConfirmed: true, signedIn: true, state: "active", portalUrl: "" });
        return Promise.resolve({});
      });

      render(<AffiliateDashboard />);
      await waitFor(() => {
        expect(screen.getByTestId("affiliate-scope-switcher")).toBeTruthy();
      });

      // Organization back button returns to /business-dashboard
      fireEvent.click(screen.getAllByRole("button", { name: /Business Dashboard/i })[0]);
      expect(mockSetLocation).toHaveBeenCalledWith("/business-dashboard");

      // Switching to Personal Affiliate navigates with explicit personal scope
      mockSetLocation.mockClear();
      fireEvent.click(screen.getByRole("button", { name: /Personal Affiliate/i }));
      expect(mockSetLocation).toHaveBeenCalledWith(
        "/business-center/affiliate/dashboard?scope=personal&from=affiliate",
      );
    });

    test.each(["physician", "trainer"])("A %s with a ready Studio can open it from the revenue page", async (professionalRole) => {
      mockLocationPath = "/business-center/affiliate/dashboard";
      mockSearch = "?scope=organization";
      mockAuthState = { user: { ...mockAuthState.user, professionalRole }, loading: false };
      const destination = professionalRole === "physician" ? "/pro/physician-clients" : "/pro/clients";
      global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ availability: {
        personal: { available: true, destination: "/dashboard" },
        organization: { available: true, destination: "/business-dashboard", organizations: [] },
        studio: { available: true, destination, readiness: "ready" },
      } }) })) as any;
      const account = { scope: "organization", organizationName: "Clinic", affiliateTrack: "business_affiliate", isActive: false };
      mockApiRequest.mockImplementation((url: string) => {
        if (url.startsWith("/api/affiliate/dashboard")) return Promise.resolve(account);
        if (url.startsWith("/api/affiliate/account")) return Promise.resolve({ account });
        return Promise.resolve({});
      });
      render(<AffiliateDashboard />);
      fireEvent.click(await screen.findByRole("button", { name: "Open My Studio" }));
      expect(mockSetLocation).toHaveBeenCalledWith(destination);
    });

    test("Organization onboarding requires Academy completion and explicit termsAccepted: true before submitting /api/affiliate/organization/setup", async () => {
      mockLocationPath = "/business-center/affiliate/dashboard";
      mockSearch = "?scope=organization&from=business";
      const readyOrgAccount = {
        scope: "organization",
        organizationId: "org-founding-1",
        organizationName: "Founding Clinic",
        affiliateTrack: "business_affiliate",
        requiredPhases: "phase_1_and_2",
        phase1CompletedAt: "2026-11-01T00:00:00Z",
        phase2CompletedAt: "2026-11-02T00:00:00Z",
        rewardfulState: "not_activated",
        rewardfulReferralUrl: null,
        rewardfulReferralToken: null,
        rewardfulCampaignId: null,
        activatedAt: null,
        isActive: false,
        hasLinkedRewardful: false,
        organizationRole: "owner",
        organizationRelationshipType: "internal_staff",
        canManage: true,
        commissionTermsStatus: "approved_founding",
        organizationRewardfulTerms: {
          name: "Founding Partner Referral Program",
          commissionRate: 50,
          commissionMonths: 48,
        },
        organizationRewardfulLifecycle: {
          state: "setup_available",
          setupAvailable: true,
          reason: "verified_paid_organization",
          commercialState: "paid",
        },
        academyProgression: makeProgression({
          phase1: { complete: true, completed: 9, total: 9 },
          phase2: { complete: true, completed: 6, total: 6 },
          specialist: { eligible: true, complete: true },
          summary: { coreComplete: true },
        }),
      };

      const originalOpen = window.open;
      window.open = jest.fn(() => null) as any;

      try {
        mockApiRequest.mockImplementation((url: string, init?: any) => {
          if (url === "/api/affiliate/dashboard?scope=organization") return Promise.resolve(readyOrgAccount);
          if (url === "/api/affiliate/account?scope=personal") return Promise.resolve({ account: null });
          if (url === "/api/affiliate/account?scope=organization") return Promise.resolve({ account: readyOrgAccount });
          if (url === "/api/affiliate/organization/setup" && init?.method === "POST") {
            return Promise.resolve({ ...readyOrgAccount, isActive: true, hasLinkedRewardful: true });
          }
          return Promise.resolve(null);
        });

        render(<AffiliateDashboard />);
        await waitFor(() => {
          expect(screen.getByTestId("partner-onboarding-checklist")).toBeTruthy();
        });
        // No hardcoded zero stats, no redundant legacy cards
        expect(screen.queryByText("$0.00")).toBeNull();
        expect(screen.queryByText("Partner Timeline")).toBeNull();
        expect(screen.queryByText("Partner Playbook")).toBeNull();
        expect(screen.queryByText("Marketing Resources")).toBeNull();
        expect(screen.getByTestId("rewardful-setup-card")).toBeTruthy();
        expect(screen.getByTestId("commission-program-card")).toBeTruthy();

        // Fill org contact fields (first test invalid single-word name -> inline error, no popup)
        const nameInput = screen.getByLabelText(/Organization contact full name/i);
        const emailInput = screen.getByLabelText(/Organization business email/i);
        fireEvent.change(nameInput, { target: { value: "Jane" } });
        fireEvent.change(emailInput, { target: { value: "owner@foundingclinic.example" } });

        // Submit button stays disabled until all 3 terms checkboxes are accepted
        const submitBtn = screen.getByRole("button", { name: /^Set Up Partner & Revenue$/i });
        expect((submitBtn as HTMLButtonElement).disabled).toBe(true);

        const checkboxes = screen.getAllByRole("checkbox");
        expect(checkboxes.length).toBe(3);
        checkboxes.forEach((cb) => fireEvent.click(cb));
        expect((submitBtn as HTMLButtonElement).disabled).toBe(false);

        // Single-word name fails inline validation without opening about:blank or calling API
        fireEvent.click(submitBtn);
        expect(screen.getByTestId("org-rewardful-setup-error")).toBeTruthy();
        expect(window.open).not.toHaveBeenCalled();
        expect(mockApiRequest).not.toHaveBeenCalledWith(
          "/api/affiliate/organization/setup",
          expect.anything(),
        );

        // Enter full name (first & last) and malformed email -> inline error, no popup
        fireEvent.change(nameInput, { target: { value: "Jane Owner" } });
        fireEvent.change(emailInput, { target: { value: "not-an-email" } });
        fireEvent.click(submitBtn);
        expect(screen.getByTestId("org-rewardful-setup-error")).toBeTruthy();
        expect(window.open).not.toHaveBeenCalled();

        // Enter valid email -> submits cleanly
        fireEvent.change(emailInput, { target: { value: "owner@foundingclinic.example" } });
        fireEvent.click(submitBtn);
        await waitFor(() => {
          expect(mockApiRequest).toHaveBeenCalledWith(
            "/api/affiliate/organization/setup",
            expect.objectContaining({
              method: "POST",
              body: JSON.stringify({
                contactName: "Jane Owner",
                email: "owner@foundingclinic.example",
                termsAccepted: true,
              }),
            }),
          );
        });
      } finally {
        window.open = originalOpen;
      }
    });

    test("blocked organization setup keeps Rewardful form visible with clear explanation and disabled submit", async () => {
      mockLocationPath = "/business-center/affiliate/dashboard";
      mockSearch = "?scope=organization&from=business";
      const blockedOrgAccount = {
        scope: "organization" as const,
        organizationId: "org-test-blocked",
        organizationName: "Isolated Blocked Clinic",
        affiliateTrack: "business_affiliate",
        requiredPhases: "phase_1_and_2",
        phase1CompletedAt: "2026-10-01T00:00:00Z",
        phase2CompletedAt: "2026-10-02T00:00:00Z",
        rewardfulState: "not_activated",
        rewardfulReferralUrl: null,
        rewardfulReferralToken: null,
        activatedAt: null,
        isActive: false,
        hasLinkedRewardful: false,
        canManage: true,
        academyProgression: makeProgression({
          phase1: { complete: true, completed: 9, total: 9 },
          phase2: { complete: true, completed: 6, total: 6 },
          specialist: { eligible: true, complete: true },
          summary: { coreComplete: true },
        }),
        organizationRewardfulLifecycle: {
          state: "not_available" as const,
          setupAvailable: false,
          reason: "stripe_verification_unavailable",
          commercialState: "paid",
        },
        organizationRewardfulTerms: null,
        commissionTermsStatus: "pending_approval" as const,
      };

      mockApiRequest.mockImplementation((url: string) => {
        if (url === "/api/affiliate/dashboard?scope=organization") return Promise.resolve(blockedOrgAccount);
        if (url === "/api/affiliate/account?scope=personal") return Promise.resolve({ account: null });
        if (url === "/api/affiliate/account?scope=organization") return Promise.resolve({ account: blockedOrgAccount });
        return Promise.resolve(null);
      });

      render(<AffiliateDashboard />);
      await waitFor(() => {
        expect(screen.getByTestId("rewardful-setup-blocker-banner")).toBeTruthy();
      });
      // Form remains visible even when activation is blocked
      expect(screen.getByTestId("org-rewardful-setup-form")).toBeTruthy();
      expect(screen.getByText(/Live Stripe payment verification is unavailable/i)).toBeTruthy();
      // Unapproved legacy 40%/60m is never shown; shows Founding 50%/48m subject to verification
      expect(screen.queryByText("40%")).toBeNull();
      expect(screen.getByText("50%")).toBeTruthy();
      expect(screen.getByText(/Individual agreement subject to verification/i)).toBeTruthy();

      // Filling inputs and checking all 3 checkboxes STILL keeps submit disabled while blocked
      fireEvent.change(screen.getByLabelText(/Organization contact full name/i), {
        target: { value: "Jane Owner" },
      });
      fireEvent.change(screen.getByLabelText(/Organization business email/i), {
        target: { value: "owner@blockedclinic.example" },
      });
      screen.getAllByRole("checkbox").forEach((cb) => fireEvent.click(cb));
      const submitBtn = screen.getByRole("button", { name: /^Set Up Partner & Revenue$/i });
      expect((submitBtn as HTMLButtonElement).disabled).toBe(true);
    });

    test("personal affiliate tab reassures organization owners that no extra personal subscription is needed for org benefits", async () => {
      mockLocationPath = "/business-center/affiliate/dashboard";
      mockSearch = "?scope=personal&from=affiliate";
      const personalBlocked = {
        scope: "personal" as const,
        affiliateTrack: "social_affiliate",
        requiredPhases: "phase_1_and_2",
        phase1CompletedAt: "2026-10-01T00:00:00Z",
        phase2CompletedAt: "2026-10-02T00:00:00Z",
        rewardfulState: "not_activated",
        rewardfulReferralUrl: null,
        rewardfulReferralToken: null,
        activatedAt: null,
        isActive: false,
        hasLinkedRewardful: false,
        canManage: true,
        academyProgression: makeProgression({
          phase1: { complete: true, completed: 9, total: 9 },
          phase2: { complete: true, completed: 6, total: 6 },
          specialist: { eligible: true, complete: true },
          summary: { coreComplete: true },
        }),
        personalEligibility: {
          eligible: false,
          enrollmentEligible: false,
          activationEligible: false,
          academyComplete: true,
          code: "QUALIFYING_PAID_SUBSCRIPTION_REQUIRED",
          reason: "An active paid Pro or Clinical subscription is required for personal affiliate participation.",
        },
      };
      const orgAccount = {
        scope: "organization" as const,
        organizationId: "org-test-1",
        organizationName: "Isolated Clinic",
        affiliateTrack: "business_affiliate",
        requiredPhases: "phase_1_and_2",
        phase1CompletedAt: null,
        phase2CompletedAt: null,
        rewardfulState: "not_activated",
        rewardfulReferralUrl: null,
        rewardfulReferralToken: null,
        activatedAt: null,
        isActive: false,
        hasLinkedRewardful: false,
        canManage: true,
      };

      mockApiRequest.mockImplementation((url: string) => {
        if (url === "/api/affiliate/dashboard?scope=personal") return Promise.resolve(personalBlocked);
        if (url === "/api/affiliate/account?scope=personal") return Promise.resolve({ account: personalBlocked });
        if (url === "/api/affiliate/account?scope=organization") return Promise.resolve({ account: orgAccount });
        return Promise.resolve(null);
      });

      render(<AffiliateDashboard />);
      await waitFor(() => {
        expect(screen.getByTestId("personal-optional-org-notice")).toBeTruthy();
      });
      expect(screen.getByText(/do not require an additional personal subscription/i)).toBeTruthy();
      expect(screen.queryByRole("button", { name: /Upgrade to Pro or Clinical/i })).toBeNull();
      // Form stays visible with submit disabled
      expect(screen.getByTestId("personal-rewardful-setup-card")).toBeTruthy();
      screen.getAllByRole("checkbox").forEach((cb) => fireEvent.click(cb));
      const submitBtn = screen.getByRole("button", { name: /Accept Terms & Activate Rewardful/i });
      expect((submitBtn as HTMLButtonElement).disabled).toBe(true);
    });

    test("eligible personal affiliate completes terms checkboxes and activates Rewardful", async () => {
      mockLocationPath = "/business-center/affiliate/dashboard";
      mockSearch = "?scope=personal&from=affiliate";
      const readyPersonal = {
        scope: "personal" as const,
        affiliateTrack: "social_affiliate",
        requiredPhases: "phase_1_and_2",
        phase1CompletedAt: "2026-10-01T00:00:00Z",
        phase2CompletedAt: "2026-10-02T00:00:00Z",
        rewardfulState: "not_activated",
        rewardfulReferralUrl: null,
        rewardfulReferralToken: null,
        activatedAt: null,
        isActive: false,
        hasLinkedRewardful: false,
        canManage: true,
        academyProgression: makeProgression({
          phase1: { complete: true, completed: 9, total: 9 },
          phase2: { complete: true, completed: 6, total: 6 },
          specialist: { eligible: true, complete: true },
          summary: { coreComplete: true },
        }),
        personalEligibility: {
          eligible: true,
          enrollmentEligible: true,
          activationEligible: true,
          academyComplete: true,
          code: "ELIGIBLE",
          reason: "verified_paid_personal_subscription",
        },
      };

      const originalOpen = window.open;
      window.open = jest.fn(() => null) as any;

      try {
        mockApiRequest.mockImplementation((url: string, init?: any) => {
          if (url === "/api/affiliate/dashboard?scope=personal") return Promise.resolve(readyPersonal);
          if (url === "/api/affiliate/account?scope=personal") return Promise.resolve({ account: readyPersonal });
          if (url === "/api/affiliate/account?scope=organization") return Promise.resolve({ account: null });
          if (url === "/api/affiliate/personal/activate" && init?.method === "POST") {
            return Promise.resolve({
              ...readyPersonal,
              isActive: true,
              hasLinkedRewardful: true,
              rewardfulState: "active",
              rewardfulReferralUrl: "https://myperfectmeals.com/?via=test-personal",
              rewardfulReferralToken: "test-personal",
              portalUrl: "https://app.getrewardful.com/sso/test-personal",
            });
          }
          return Promise.resolve(null);
        });

        render(<AffiliateDashboard />);
        await waitFor(() => {
          expect(screen.getByTestId("personal-rewardful-setup-card")).toBeTruthy();
        });
        expect(screen.queryByTestId("rewardful-setup-blocker-banner")).toBeNull();
        expect(screen.getByText("30%")).toBeTruthy();

        const submitBtn = screen.getByRole("button", { name: /Accept Terms & Activate Rewardful/i });
        expect((submitBtn as HTMLButtonElement).disabled).toBe(true);
        screen.getAllByRole("checkbox").forEach((cb) => fireEvent.click(cb));
        expect((submitBtn as HTMLButtonElement).disabled).toBe(false);

        fireEvent.click(submitBtn);
        await waitFor(() => {
          expect(mockApiRequest).toHaveBeenCalledWith(
            "/api/affiliate/personal/activate",
            expect.objectContaining({
              method: "POST",
              body: JSON.stringify({ termsAccepted: true }),
            }),
          );
        });
      } finally {
        window.open = originalOpen;
      }
    });

    test("AcademyHome shows Organization Partner handoff pointing directly to Partner & Revenue setup after Phase 2", async () => {
      mockLocationPath = "/academy";
      mockApiRequest.mockImplementation((url: string) => {
        if (url.includes("/api/academy/platform-mastery/status")) {
          const progress: Record<string, any> = {};
          for (let i = 1; i <= 9; i++) progress[`lesson-0${i}`] = { status: "completed", score: 95 };
          return Promise.resolve({
            enrolled: true,
            isCertificationTrack: true,
            certStatus: "certified",
            progress,
            certificateNumber: "PM-ORG",
          });
        }
        if (url.includes("/api/certifications/academy-progression")) {
          return Promise.resolve(
            makeProgression({
              phase1: { complete: true, completed: 9, total: 9 },
              phase2: { complete: true, completed: 6, total: 6 },
              specialist: { eligible: true, complete: true },
              summary: { coreComplete: true },
            }),
          );
        }
        if (url === "/api/affiliate/account?scope=personal") {
          return Promise.resolve({ account: null });
        }
        if (url === "/api/affiliate/account?scope=organization") {
          return Promise.resolve({
            account: { scope: "organization", affiliateTrack: "business_affiliate", isActive: false },
          });
        }
        return Promise.resolve({});
      });

      render(<AcademyHome />);
      await waitFor(() => {
        expect(screen.getByTestId("academy-organization-handoff")).toBeTruthy();
      });
      fireEvent.click(screen.getByRole("button", { name: /Continue to Partner & Revenue Setup/i }));
      expect(mockSetLocation).toHaveBeenCalledWith(
        "/business-center/affiliate/dashboard?scope=organization&from=business",
      );
    });
  });
});
