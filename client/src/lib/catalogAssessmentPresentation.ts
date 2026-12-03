interface CatalogAssessment {
  recommendationStatus?: string;
  evidenceStatus?: string;
  needsProfileReview?: boolean;
  policyUnresolved?: boolean;
}

export function catalogAssessmentPresentation(
  product: CatalogAssessment,
  evidenceVerified = true,
) {
  if (product.needsProfileReview) {
    return {
      label: "Needs profile review",
      matched: false,
    };
  }

  if (product.policyUnresolved) {
    return {
      label: "Profile-guided option · product rule not cleared",
      matched: false,
    };
  }

  if (
    evidenceVerified &&
    product.evidenceStatus === "eligible" &&
    product.recommendationStatus === "profile_matched_pick"
  ) {
    return {
      label: "Profile-Matched Pick · check current label",
      matched: true,
    };
  }

  return {
    label: "Check Current Label",
    matched: false,
  };
}
