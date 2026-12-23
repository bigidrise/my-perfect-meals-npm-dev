import { useAuth } from "@/contexts/AuthContext";
import { useHousehold } from "@/contexts/HouseholdContext";
import { useMyPerfectMenuBuilder } from "@/hooks/useMyPerfectMenuBuilder";
import { useEffectiveClinicalProtocols } from "@/hooks/useEffectiveClinicalProtocols";
import { resolveClinicalModeFromProtocols } from "@shared/clinical/clinicalModeResolver";
import { BUILDER_NS } from "@shared/builderNamespaces";

/**
 * Resolve ordinary meal transfers against the authenticated subject,
 * never against the last builder visited in local storage.
 */
export function useMealPlanDestinationAuthority() {
  const { user, loading: authLoading } = useAuth();
  const household = useHousehold();

  const householdProfileId = household.isHousehold
    ? household.activeProfileId || undefined
    : undefined;

  const profileUnverified = Boolean(
    householdProfileId &&
    household.activeProfile?.id !== householdProfileId
  );

  const assignment = useMyPerfectMenuBuilder(householdProfileId);
  const expectedSubjectId = householdProfileId || user?.id;
  const expectedSubjectKind = householdProfileId ? "household" : "user";

  const subjectVerified = Boolean(
    expectedSubjectId &&
    assignment.data?.subject?.id === expectedSubjectId &&
    assignment.data?.subject?.kind === expectedSubjectKind
  );

  const builder = subjectVerified
    ? assignment.data?.builder
    : undefined;

  const needsClinicalResolution =
    !householdProfileId && builder?.key === "anti_inflammatory";

  const clinical = useEffectiveClinicalProtocols(
    needsClinicalResolution ? user?.id : null
  );

  const loading = Boolean(
    authLoading ||
    household.loading ||
    assignment.isFetching ||
    (needsClinicalResolution && clinical.isFetching)
  );

  const clinicalUnverified = Boolean(
    needsClinicalResolution &&
    (!clinical.data ||
      clinical.data.subjectUserId !== user?.id ||
      clinical.isError)
  );

  let namespace: string | undefined;

  if (householdProfileId) {
    namespace = BUILDER_NS.GENERAL_NUTRITION;
  } else {
    switch (builder?.key) {
      case "general_nutrition":
        namespace = BUILDER_NS.GENERAL_NUTRITION;
        break;
      case "diabetic":
        namespace = BUILDER_NS.DIABETIC;
        break;
      case "glp1":
        namespace = BUILDER_NS.GLP1;
        break;
      case "anti_inflammatory":
        if (!clinicalUnverified) {
          namespace = resolveClinicalModeFromProtocols(
            clinical.protocols
          ).namespace;
        }
        break;
    }
  }

  const ready = Boolean(
    user?.id &&
    !loading &&
    !profileUnverified &&
    !assignment.isError &&
    subjectVerified &&
    builder &&
    !clinicalUnverified &&
    namespace
  );

  return {
    ready,
    loading,
    namespace: ready ? namespace : undefined,
    subjectId: ready ? expectedSubjectId : undefined,
    householdProfileId,
    builderKey: householdProfileId
      ? "general_nutrition" as const
      : builder?.key,
    refresh: async () => {
      await assignment.refetch();
      if (needsClinicalResolution) await clinical.refetch();
    },
  };
}
