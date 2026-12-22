import type { WorkspaceAvailability } from "@shared/workspaceAvailability";
import { deriveStudioNavigationAccess } from "../studioNavigationAccess";

function availability(
  studio: Partial<WorkspaceAvailability["studio"]> = {},
): WorkspaceAvailability {
  return {
    personal: { available: true, destination: "/dashboard" },
    organization: {
      available: false,
      destination: null,
      organizations: [],
    },
    studio: {
      available: true,
      destination: "/pro/clients",
      readiness: "ready",
      ...studio,
    },
  };
}

describe("Studio navigation access", () => {
  it("exposes isolated physician navigation without requiring live clinical readiness", () => {
    const access = deriveStudioNavigationAccess(availability({
      destination: "/pro-portal",
      readiness: "professional_setup_required",
      kind: "clinic",
    }), null, {
      development: true,
      operatingStatus: "demo_only",
      physicianInterface: "original",
    });

    expect(access).toEqual({
      studioVisible: true,
      studioDestination: "/pro/physician-clients",
      proPortalVisible: true,
      proPortalDestination: "/pro/physician-clients",
      careTeamVisible: true,
      careTeamDestination: "/care-team/physician",
    });
  });

  it.each([
    { development: false, operatingStatus: "demo_only", physicianInterface: "original" },
    { development: true, operatingStatus: null, physicianInterface: "original" },
    { development: true, operatingStatus: "demo_only", physicianInterface: null },
  ])("does not expose isolated navigation outside its designated presentation context: %p", (presentation) => {
    const access = deriveStudioNavigationAccess(availability({
      destination: "/pro-portal",
      readiness: "professional_setup_required",
      kind: "clinic",
    }), null, presentation);

    expect(access.careTeamVisible).toBe(false);
    expect(access.proPortalVisible).toBe(false);
  });

  it("does not expose isolated navigation before workspace discovery", () => {
    const access = deriveStudioNavigationAccess(null, null, {
      development: true,
      operatingStatus: "demo_only",
      physicianInterface: "original",
    });

    expect(access.careTeamVisible).toBe(false);
    expect(access.proPortalVisible).toBe(false);
  });

  it.each(["general_nutrition", "legacy_provider", null])(
    "keeps an authorized Studio and its Care Team visible for atypical role %p",
    (role) => {
      const access = deriveStudioNavigationAccess(availability(), role);

      expect(access.studioVisible).toBe(true);
      expect(access.studioDestination).toBe("/pro/clients");
      expect(access.proPortalVisible).toBe(true);
      expect(access.careTeamVisible).toBe(true);
      expect(access.careTeamDestination).toBe("/care-team/trainer");
    },
  );

  it.each([undefined, null])(
    "does not hide Care Team when optional role context is %p",
    (role) => {
      const access = deriveStudioNavigationAccess(availability(), role);
      expect(access.careTeamVisible).toBe(true);
      expect(access.careTeamDestination).toBe("/care-team/trainer");
    },
  );

  it("does not let a missing optional operating context hide an authorized physician's Care Team", () => {
    const access = deriveStudioNavigationAccess(availability({
      destination: "/pro/physician-clients",
      operatingContext: null,
    }), "physician");
    expect(access.careTeamVisible).toBe(true);
    expect(access.careTeamDestination).toBe("/care-team/physician");
  });

  it.each([
    { available: false },
    { readiness: null },
    { readiness: "phase2_required" as const },
    { destination: null },
    { destination: "/business-dashboard" },
  ])("does not expose Care Team without ready, authorized Studio navigation: %p", (studio) => {
    const access = deriveStudioNavigationAccess(availability(studio), undefined);
    expect(access.careTeamVisible).toBe(false);
    expect(access.careTeamDestination).toBeNull();
  });

  it("does not grant Studio navigation without authoritative availability", () => {
    const access = deriveStudioNavigationAccess(
      availability({ available: false, destination: null, readiness: null }),
      "trainer",
    );

    expect(access.studioVisible).toBe(false);
    expect(access.proPortalVisible).toBe(false);
    expect(access.careTeamVisible).toBe(false);
  });

  it("does not route a Business owner or restricted Clinic to Trainer", () => {
    const access = deriveStudioNavigationAccess(availability({
      destination: "/pro-portal", readiness: "professional_setup_required",
      kind: "clinic", operatingContext: null,
    }), "business");
    expect(access.studioVisible).toBe(true);
    expect(access.studioDestination).toBe("/pro-portal");
    expect(access.careTeamVisible).toBe(false);
    expect(access.careTeamDestination).toBeNull();
  });

  it("does not infer access while availability is unresolved", () => {
    expect(deriveStudioNavigationAccess(null, "physician")).toEqual({
      studioVisible: false,
      studioDestination: null,
      proPortalVisible: false,
      proPortalDestination: null,
      careTeamVisible: false,
      careTeamDestination: null,
    });
  });

  it.each([
    ["trainer", "/care-team/trainer", "/pro/clients"],
    ["physician", "/care-team/physician", "/pro/physician-clients"],
  ])(
    "selects the correct Care Team surface for %s",
    (role, careTeamDestination, portalDestination) => {
      const access = deriveStudioNavigationAccess(
        availability({ destination: portalDestination }),
        role,
      );

      expect(access.studioVisible).toBe(true);
      expect(access.proPortalVisible).toBe(true);
      expect(access.proPortalDestination).toBe(portalDestination);
      expect(access.careTeamVisible).toBe(true);
      expect(access.careTeamDestination).toBe(careTeamDestination);
    },
  );

  it("shows setup navigation without exposing Studio tools before readiness", () => {
    const access = deriveStudioNavigationAccess(
      availability({
        destination: "/professional-dashboard",
        readiness: "professional_setup_required",
      }),
      "trainer",
    );

    expect(access.studioVisible).toBe(true);
    expect(access.studioDestination).toBe("/professional-dashboard");
    expect(access.proPortalVisible).toBe(false);
    expect(access.careTeamVisible).toBe(false);
  });
});