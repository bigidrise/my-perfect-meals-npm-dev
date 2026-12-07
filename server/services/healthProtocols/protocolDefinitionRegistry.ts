import {
  nutritionProtocolDefinitionSchema,
  type NutritionProtocolDefinition,
} from "../../../shared/nutritionProtocolContract";

export interface ProtocolReferenceCatalog {
  readonly evidenceIds: readonly string[];
  readonly activationPolicyIds: readonly string[];
  readonly profileSchemaIds: readonly string[];
  readonly profileFieldIds: readonly string[];
  readonly ownershipPolicyIds: readonly string[];
  readonly visibilityPolicyIds: readonly string[];
  readonly applicabilityPolicyIds: readonly string[];
  readonly authorityPolicyIds: readonly string[];
  readonly adaptationHandlerIds: readonly string[];
  readonly adequacyPolicyIds: readonly string[];
  readonly hydrationDefinitionIds: readonly string[];
  readonly escalationPolicyIds: readonly string[];
  readonly validationCheckIds: readonly string[];
  readonly contractSuiteIds: readonly string[];
  readonly localizationKeys: Readonly<{
    en: readonly string[];
    es: readonly string[];
  }>;
  readonly approvals: readonly Readonly<{
    reference: string;
    protocolId: NutritionProtocolDefinition["id"];
    version: string;
    contentHash: string;
    status: "reviewed" | "runtime_authorized";
  }>[];
}

export interface ProtocolRegistrationIssue {
  readonly code:
    | "INVALID_DEFINITION"
    | "DUPLICATE_ID"
    | "UNKNOWN_REFERENCE"
    | "UNDECLARED_EVIDENCE"
    | "INVALID_APPROVAL"
    | "INVALID_CLASSIFICATION";
  readonly path: string;
  readonly message: string;
}

export type ProtocolRegistrationResult =
  | {
      readonly ok: true;
      readonly definitions: readonly NutritionProtocolDefinition[];
      readonly runtimeAuthorityGranted: false;
    }
  | {
      readonly ok: false;
      readonly issues: readonly ProtocolRegistrationIssue[];
      readonly runtimeAuthorityGranted: false;
    };

/**
 * Pure offline registration validation.
 * Reference catalogs are supplied by the caller.
 * No runtime activation, handler execution or clinical authority is granted.
 */
export function validateProtocolRegistration(
  inputs: readonly unknown[],
  catalog: ProtocolReferenceCatalog,
): ProtocolRegistrationResult {
  const issues: ProtocolRegistrationIssue[] = [];
  const definitions: NutritionProtocolDefinition[] = [];
  const identities = new Set<string>();

  function issue(
    code: ProtocolRegistrationIssue["code"],
    path: string,
    message: string,
  ): void {
    issues.push({ code, path, message });
  }

  function reference(
    value: string,
    allowed: readonly string[],
    path: string,
  ): void {
    if (!allowed.includes(value)) {
      issue("UNKNOWN_REFERENCE", path, value);
    }
  }

  function references(
    values: readonly string[],
    allowed: readonly string[],
    path: string,
  ): void {
    unique(values, path);
    values.forEach((value, index) =>
      reference(value, allowed, path + "." + index));
  }

  function unique(values: readonly string[], path: string): void {
    const seen = new Set<string>();
    values.forEach((value, index) => {
      if (seen.has(value)) {
        issue("DUPLICATE_ID", path + "." + index, value);
      }
      seen.add(value);
    });
  }

  function localization(
    value: { en?: string; es?: string },
    path: string,
  ): void {
    if (typeof value.en !== "string" || typeof value.es !== "string") {
      issue("INVALID_DEFINITION", path, "English and Spanish localization keys are required.");
      return;
    }

    reference(value.en, catalog.localizationKeys.en, path + ".en");
    reference(value.es, catalog.localizationKeys.es, path + ".es");
  }

  inputs.forEach((input, index) => {
    const root = "definitions." + index;
    const parsed = nutritionProtocolDefinitionSchema.safeParse(input);

    if (!parsed.success) {
      parsed.error.issues.forEach((error) =>
        issue(
          "INVALID_DEFINITION",
          [root, ...error.path].join("."),
          error.message,
        ));
      return;
    }

    const definition = parsed.data;
    const identity = definition.id + "@" + definition.version;

    if (identities.has(identity)) {
      issue("DUPLICATE_ID", root + ".id", identity);
    }
    identities.add(identity);

    reference(
      definition.activation.policyId,
      catalog.activationPolicyIds,
      root + ".activation.policyId",
    );
    unique(
      definition.activation.supportedSubjects,
      root + ".activation.supportedSubjects",
    );
    unique(
      definition.activation.allowedSources,
      root + ".activation.allowedSources",
    );

    reference(
      definition.profile.schemaId,
      catalog.profileSchemaIds,
      root + ".profile.schemaId",
    );
    reference(
      definition.profile.fieldOwnershipPolicyId,
      catalog.ownershipPolicyIds,
      root + ".profile.fieldOwnershipPolicyId",
    );

    unique(
      definition.profile.sections.flatMap((section) => section.fieldIds),
      root + ".profile.fields",
    );

    definition.profile.sections.forEach((section, sectionIndex) => {
      const path = root + ".profile.sections." + sectionIndex;
      references(section.fieldIds, catalog.profileFieldIds, path + ".fieldIds");
      localization(section.localization, path + ".localization");

      if (section.visibilityPolicyId) {
        reference(
          section.visibilityPolicyId,
          catalog.visibilityPolicyIds,
          path + ".visibilityPolicyId",
        );
      }
    });

    references(
      definition.evidenceReferences,
      catalog.evidenceIds,
      root + ".evidenceReferences",
    );

    unique(
      definition.rules.map((rule) => rule.id),
      root + ".rules",
    );

    definition.rules.forEach((rule, ruleIndex) => {
      const path = root + ".rules." + ruleIndex;

      references(
        rule.evidenceReferences,
        catalog.evidenceIds,
        path + ".evidenceReferences",
      );

      rule.evidenceReferences.forEach((id) => {
        if (!definition.evidenceReferences.includes(id)) {
          issue("UNDECLARED_EVIDENCE", path + ".evidenceReferences", id);
        }
      });

      reference(
        rule.applicabilityPolicyId,
        catalog.applicabilityPolicyIds,
        path + ".applicabilityPolicyId",
      );
      reference(
        rule.requiredAuthorityPolicyId,
        catalog.authorityPolicyIds,
        path + ".requiredAuthorityPolicyId",
      );

      localization(rule.explanation, path + ".explanation");

      if (
        (rule.effect.kind === "escalation") !==
        (rule.classification === "escalation")
      ) {
        issue(
          "INVALID_CLASSIFICATION",
          path + ".classification",
          "Escalation effects require escalation classification.",
        );
      }

      switch (rule.effect.kind) {
        case "food_directive":
          if (rule.classification !== "mandatory") {
            issue(
              "INVALID_CLASSIFICATION",
              path + ".classification",
              "Exact food directives require mandatory classification.",
            );
          }
          break;
        case "adaptation":
          reference(
            rule.effect.handlerId,
            catalog.adaptationHandlerIds,
            path + ".effect.handlerId",
          );
          break;
        case "adequacy":
          reference(
            rule.effect.policyId,
            catalog.adequacyPolicyIds,
            path + ".effect.policyId",
          );
          break;
        case "hydration_claim":
          reference(
            rule.effect.registryDefinitionId,
            catalog.hydrationDefinitionIds,
            path + ".effect.registryDefinitionId",
          );
          break;
        case "escalation":
          reference(
            rule.effect.policyId,
            catalog.escalationPolicyIds,
            path + ".effect.policyId",
          );
          break;
      }
    });

    references(
      definition.validation.requiredCheckIds,
      catalog.validationCheckIds,
      root + ".validation.requiredCheckIds",
    );
    references(
      definition.validation.requiredContractSuiteIds,
      catalog.contractSuiteIds,
      root + ".validation.requiredContractSuiteIds",
    );

    localization(definition.localization, root + ".localization");

    const review = definition.review;

    if (
      review.status === "reviewed" ||
      review.status === "runtime_authorized"
    ) {
      const matches = catalog.approvals.filter((approval) =>
        approval.reference === review.approvalReference &&
        approval.protocolId === definition.id &&
        approval.version === definition.version &&
        approval.contentHash === review.approvedContentHash &&
        approval.status === review.status,
      );

      if (matches.length !== 1) {
        issue(
          "INVALID_APPROVAL",
          root + ".review",
          "A unique matching approval record is required.",
        );
      }
    }

    definitions.push(definition);
  });

  return issues.length
    ? { ok: false, issues, runtimeAuthorityGranted: false }
    : { ok: true, definitions, runtimeAuthorityGranted: false };
}
