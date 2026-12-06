import fs from "node:fs";
import ts from "typescript";
import {
  nutritionProtocolDefinitionSchema,
  type NutritionProtocolDefinition,
} from "../../shared/nutritionProtocolContract";
import {
  validateProtocolRegistration,
  type ProtocolReferenceCatalog,
} from "../services/healthProtocols/protocolDefinitionRegistry";

const catalog: ProtocolReferenceCatalog = {
  evidenceIds: ["synthetic.evidence", "synthetic.other"],
  activationPolicyIds: ["synthetic.activation"],
  profileSchemaIds: ["synthetic.profile"],
  profileFieldIds: ["synthetic.symptom", "synthetic.status"],
  ownershipPolicyIds: ["synthetic.ownership"],
  visibilityPolicyIds: ["synthetic.visibility"],
  applicabilityPolicyIds: ["synthetic.applicability"],
  authorityPolicyIds: ["synthetic.authority"],
  adaptationHandlerIds: ["synthetic.adaptation"],
  adequacyPolicyIds: ["synthetic.adequacy"],
  hydrationDefinitionIds: ["synthetic.hydration"],
  escalationPolicyIds: ["synthetic.escalation"],
  validationCheckIds: ["synthetic.check"],
  contractSuiteIds: ["synthetic.suite"],
  localizationKeys: {
    en: ["synthetic.label"],
    es: ["synthetic.label"],
  },
  approvals: [],
};

function fixture(
  id: NutritionProtocolDefinition["id"] = "oncology",
): NutritionProtocolDefinition {
  return {
    id,
    version: "1.0.0",
    profileSchemaVersion: 1,
    review: { status: "research" },
    activation: {
      policyId: "synthetic.activation",
      supportedSubjects: ["account"],
      allowedSources: ["user"],
    },
    profile: {
      schemaId: "synthetic.profile",
      fieldOwnershipPolicyId: "synthetic.ownership",
      sections: [{
        category: "symptoms",
        fieldIds: ["synthetic.symptom"],
        localization: {
          en: "synthetic.label",
          es: "synthetic.label",
        },
      }],
    },
    evidenceReferences: ["synthetic.evidence"],
    rules: [{
      id: "synthetic.rule",
      evidenceReferences: ["synthetic.evidence"],
      applicabilityPolicyId: "synthetic.applicability",
      requiredAuthorityPolicyId: "synthetic.authority",
      classification: "guidance",
      effect: {
        kind: "adaptation",
        handlerId: "synthetic.adaptation",
      },
      explanation: {
        en: "synthetic.label",
        es: "synthetic.label",
      },
    }],
    validation: {
      requiredCheckIds: ["synthetic.check"],
      requiredContractSuiteIds: ["synthetic.suite"],
    },
    localization: {
      en: "synthetic.label",
      es: "synthetic.label",
    },
  };
}

function expectRejected(
  input: unknown,
  code: string,
  references = catalog,
): void {
  const result = validateProtocolRegistration([input], references);
  expect(result.ok).toBe(false);
  expect(result.runtimeAuthorityGranted).toBe(false);
  if (result.ok === false) {
    expect(result.issues.map((issue) => issue.code)).toContain(code);
  }
}

describe("Offline universal nutrition protocol contract", () => {
  test("oncology and liver use the same reusable contract", () => {
    const result = validateProtocolRegistration(
      [fixture("oncology"), fixture("liver_support")],
      catalog,
    );
    expect(result.ok).toBe(true);
    expect(result.runtimeAuthorityGranted).toBe(false);
  });

  test.each(["", "1", "v1.0.0", "1.0", "1x0x0"])(
    "rejects invalid version %s",
    (version) => {
      expectRejected(
        { ...fixture(), version },
        "INVALID_DEFINITION",
      );
    },
  );

  test("rejects unknown protocol identity", () => {
    expectRejected(
      { ...fixture(), id: "unknown_protocol" },
      "INVALID_DEFINITION",
    );
  });

  test("rejects duplicate protocol versions", () => {
    const result = validateProtocolRegistration(
      [fixture(), fixture()],
      catalog,
    );
    expect(result.ok).toBe(false);
    if (result.ok === false) {
      expect(result.issues.map((issue) => issue.code))
        .toContain("DUPLICATE_ID");
    }
  });

  test("rejects unknown evidence", () => {
    expectRejected(
      { ...fixture(), evidenceReferences: ["missing.evidence"] },
      "UNKNOWN_REFERENCE",
    );
  });

  test("rejects undeclared rule evidence", () => {
    const input = fixture();
    input.rules[0].evidenceReferences = ["synthetic.other"];
    expectRejected(input, "UNDECLARED_EVIDENCE");
  });

  test("rejects duplicate rule identities", () => {
    const input = fixture();
    input.rules.push(input.rules[0]);
    expectRejected(input, "DUPLICATE_ID");
  });

  test("rejects duplicate profile fields", () => {
    const input = fixture();
    input.profile.sections[0].fieldIds.push("synthetic.symptom");
    expectRejected(input, "DUPLICATE_ID");
  });

  test("rejects unknown profile fields", () => {
    const input = fixture();
    input.profile.sections[0].fieldIds = ["missing.field"];
    expectRejected(input, "UNKNOWN_REFERENCE");
  });

  test("rejects unsupported adaptation handlers", () => {
    const input = fixture();
    input.rules[0].effect = {
      kind: "adaptation",
      handlerId: "missing.handler",
    };
    expectRejected(input, "UNKNOWN_REFERENCE");
  });

  test("rejects unsupported effect types", () => {
    const input = fixture();
    expectRejected({
      ...input,
      rules: [{
        ...input.rules[0],
        effect: { kind: "unknown_effect" },
      }],
    }, "INVALID_DEFINITION");
  });

  test("reuses existing nutrient unit validation", () => {
    const input = fixture();
    input.rules[0].classification = "mandatory";
    input.rules[0].effect = {
      kind: "food_directive",
      directive: {
        kind: "nutrient_bound",
        nutrient: "sodium",
        comparator: "at_most",
        amount: 1,
        unit: "g",
        scope: "per_day",
      },
    };
    expectRejected(input, "INVALID_DEFINITION");
  });

  test("accepts structurally valid synthetic directive without authority", () => {
    const input = fixture();
    input.rules[0].classification = "mandatory";
    input.rules[0].effect = {
      kind: "food_directive",
      directive: {
        kind: "avoid_ingredient",
        ingredientKey: "synthetic-test-ingredient",
      },
    };
    const result = validateProtocolRegistration([input], catalog);
    expect(result.ok).toBe(true);
    expect(result.runtimeAuthorityGranted).toBe(false);
  });

  test("rejects incompatible directive classification", () => {
    const input = fixture();
    input.rules[0].effect = {
      kind: "food_directive",
      directive: {
        kind: "avoid_ingredient",
        ingredientKey: "synthetic-test-ingredient",
      },
    };
    expectRejected(input, "INVALID_CLASSIFICATION");
  });

  test("rejects incompatible escalation classification", () => {
    const input = fixture();
    input.rules[0].effect = {
      kind: "escalation",
      policyId: "synthetic.escalation",
    };
    expectRejected(input, "INVALID_CLASSIFICATION");
  });

  test("rejects unknown hydration references", () => {
    const input = fixture();
    input.rules[0].effect = {
      kind: "hydration_claim",
      registryDefinitionId: "missing.hydration",
    };
    expectRejected(input, "UNKNOWN_REFERENCE");
  });

  test("accepts registered synthetic hydration references", () => {
    const input = fixture();
    input.rules[0].effect = {
      kind: "hydration_claim",
      registryDefinitionId: "synthetic.hydration",
    };
    expect(validateProtocolRegistration([input], catalog).ok)
      .toBe(true);
  });

  test("requires both English and Spanish references", () => {
    expectRejected({
      ...fixture(),
      localization: { en: "synthetic.label" },
    }, "INVALID_DEFINITION");
  });

  test("rejects missing Spanish catalog reference", () => {
    expectRejected(fixture(), "UNKNOWN_REFERENCE", {
      ...catalog,
      localizationKeys: {
        en: ["synthetic.label"],
        es: [],
      },
    });
  });

  test("research cannot claim clinical approval", () => {
    expectRejected({
      ...fixture(),
      review: {
        status: "research",
        approvalReference: "synthetic.approval",
      },
    }, "INVALID_DEFINITION");
  });

  test("reviewed definitions require approval metadata", () => {
    expectRejected({
      ...fixture(),
      review: { status: "reviewed" },
    }, "INVALID_DEFINITION");
  });

  test("rejects unmatched approval records", () => {
    expectRejected({
      ...fixture(),
      review: {
        status: "reviewed",
        approvalReference: "synthetic.approval",
        approvedContentHash: "a".repeat(64),
      },
    }, "INVALID_APPROVAL");
  });

  test("matching offline approval never grants runtime authority", () => {
    const input = fixture();
    input.review = {
      status: "runtime_authorized",
      approvalReference: "synthetic.approval",
      approvedContentHash: "a".repeat(64),
    };
    const result = validateProtocolRegistration([input], {
      ...catalog,
      approvals: [{
        reference: "synthetic.approval",
        protocolId: "oncology",
        version: "1.0.0",
        contentHash: "a".repeat(64),
        status: "runtime_authorized",
      }],
    });
    expect(result.ok).toBe(true);
    expect(result.runtimeAuthorityGranted).toBe(false);
  });

  test("rejects unexpected executable configuration fields", () => {
    expectRejected({
      ...fixture(),
      execute: "synthetic.execution",
    }, "INVALID_DEFINITION");
  });

  test("validation is deterministic and does not mutate inputs", () => {
    const inputs = [fixture(), fixture("liver_support")];
    const before = JSON.stringify({ inputs, catalog });
    const first = validateProtocolRegistration(inputs, catalog);
    const second = validateProtocolRegistration(inputs, catalog);

    expect(first).toEqual(second);
    expect(JSON.stringify({ inputs, catalog })).toBe(before);

    if (first.ok) {
      expect(first.definitions[0]).not.toBe(inputs[0]);
    }
  });

  test.each(["development", "production", "test"])(
    "registration grants no runtime authority in %s",
    (environment) => {
      const previous = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = environment;
        const result = validateProtocolRegistration([fixture()], catalog);
        expect(result.ok).toBe(true);
        expect(result.runtimeAuthorityGranted).toBe(false);
      } finally {
        if (previous === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previous;
      }
    },
  );

  test("shared schema independently accepts synthetic research definitions", () => {
    expect(nutritionProtocolDefinitionSchema.safeParse(fixture()).success)
      .toBe(true);
  });
});

describe("Offline protocol dependency isolation", () => {
  const allowedDependencies: Record<string, string[]> = {
    "shared/nutritionProtocolContract.ts": [
      "zod",
      "./clinicalMealAuthority",
      "./healthProtocolState",
    ],
    "shared/clinicalMealAuthority.ts": [
      "zod",
      "./healthProtocolState",
    ],
    "shared/healthProtocolState.ts": [],
    "server/services/healthProtocols/protocolDefinitionRegistry.ts": [
      "../../../shared/nutritionProtocolContract",
    ],
  };

  test.each(Object.entries(allowedDependencies))(
    "%s permits only approved offline dependencies",
    (filename, allowed) => {
      const source = ts.createSourceFile(
        filename,
        fs.readFileSync(filename, "utf8"),
        ts.ScriptTarget.Latest,
        true,
      );

      const dependencies: string[] = [];

      function inspect(node: ts.Node): void {
        if (
          (ts.isImportDeclaration(node) ||
            ts.isExportDeclaration(node)) &&
          node.moduleSpecifier
        ) {
          expect(ts.isStringLiteral(node.moduleSpecifier)).toBe(true);
          if (ts.isStringLiteral(node.moduleSpecifier)) {
            dependencies.push(node.moduleSpecifier.text);
          }
        }

        if (ts.isImportEqualsDeclaration(node)) {
          throw new Error("Unexpected import assignment");
        }

        if (
          ts.isCallExpression(node) &&
          (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            node.expression.getText(source) === "require")
        ) {
          throw new Error("Unexpected dynamic dependency");
        }

        ts.forEachChild(node, inspect);
      }

      inspect(source);

      expect([...new Set(dependencies)].sort())
        .toEqual([...allowed].sort());
    },
  );

  test.each(["development", "production", "test"])(
    "isolated module initialization remains offline in %s",
    (environment) => {
      const previous = process.env.NODE_ENV;
      process.env.NODE_ENV = environment;

      const databaseFactory = jest.fn(() => {
        throw new Error("Unexpected database import");
      });

      jest.doMock("../db", databaseFactory);

      try {
        jest.isolateModules(() => {
          const registry = require(
            "../services/healthProtocols/protocolDefinitionRegistry"
          ) as typeof import(
            "../services/healthProtocols/protocolDefinitionRegistry"
          );

          const result = registry.validateProtocolRegistration(
            [fixture()],
            catalog,
          );

          expect(result.ok).toBe(true);
          expect(result.runtimeAuthorityGranted).toBe(false);
        });

        expect(databaseFactory).not.toHaveBeenCalled();
      } finally {
        jest.dontMock("../db");
        if (previous === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previous;
      }
    },
  );

  test("existing shadow authority remains inactive", () => {
    const source = fs.readFileSync(
      "server/services/healthProtocols/resolveClinicalMealAuthority.ts",
      "utf8",
    );

    expect(source).toContain("effectiveForFood: null");
    expect(source).toContain(
      'activationGate: "shadow_only_reconciliation_required"',
    );
  });
});
