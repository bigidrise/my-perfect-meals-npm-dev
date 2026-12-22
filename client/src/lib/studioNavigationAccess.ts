import type { WorkspaceAvailability } from "@shared/workspaceAvailability";

export interface StudioNavigationAccess {
  studioVisible: boolean;
  studioDestination: string | null;
  proPortalVisible: boolean;
  proPortalDestination: string | null;
  careTeamVisible: boolean;
  careTeamDestination: string | null;
}

export function deriveStudioNavigationAccess(
  availability: WorkspaceAvailability | null,
  professionalRole: string | null | undefined,
  presentation?: {
    development: boolean;
    operatingStatus?: string | null;
    physicianInterface?: string | null;
  },
): StudioNavigationAccess {
  // Navigation only. These destinations are handled by the isolated
  // Development physician adapter, which independently verifies its grant.
  // Never treat this presentation marker as live clinical authorization.
  const isolatedPhysicianNavigation =
    presentation?.development === true &&
    presentation.operatingStatus === "demo_only" &&
    presentation.physicianInterface === "original" &&
    availability?.studio.available === true &&
    availability.studio.kind === "clinic";

  if (isolatedPhysicianNavigation) {
    return {
      studioVisible: true,
      studioDestination: "/pro/physician-clients",
      proPortalVisible: true,
      proPortalDestination: "/pro/physician-clients",
      careTeamVisible: true,
      careTeamDestination: "/care-team/physician",
    };
  }

  const studioVisible =
    availability?.studio.available === true &&
    typeof availability.studio.destination === "string";
  const studioDestination = studioVisible
    ? availability.studio.destination
    : null;
  const proPortalVisible =
    studioVisible &&
    availability?.studio.readiness === "ready" &&
    studioDestination?.startsWith("/pro/") === true;
  const careTeamVisible = proPortalVisible;

  return {
    studioVisible,
    studioDestination,
    proPortalVisible,
    proPortalDestination: proPortalVisible ? studioDestination : null,
    careTeamVisible,
    careTeamDestination: careTeamVisible
      ? professionalRole === "physician"
        ? "/care-team/physician"
        : "/care-team/trainer"
      : null,
  };
}