jest.mock("../db", () => ({ db: {
  transaction: jest.fn(),
  select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ conditions: [], primary: null }] }) }) }),
} }));
jest.mock("../services/labProtocolOwnership", () => ({ getPhysicianLockStatus: jest.fn(async () => false) }));
import fs from "fs";
import path from "path";
import ts from "typescript";
import { db } from "../db";
import { users } from "@shared/schema";
import { eq } from "drizzle-orm";
import { normalizeClinicalProtocols } from "@shared/clinicalProtocolIdentity";
import { PREGNANCY_CUSTOMER_AVAILABLE, PREGNANCY_PAUSE_MESSAGE, retainPregnancySupport } from "@shared/pregnancyAvailability";
import { getPhysicianLockStatus } from "../services/labProtocolOwnership";
import { oncologyDisplayCopy } from "../utils/oncologyDisplayCopy";
import { requestLanguageContext } from "../utils/languageInstruction";
import {
  ConsumerOncologyError,
  SELF_SELECTABLE_SPECIALTY_CONDITIONS,
  saveConsumerSpecialtySupport,
  saveConsumerSpecialtyConditions,
} from "../services/consumerOncologySupport";

// Execute the actual registered callback without booting unrelated services or
// using a real database, session, or patient account.
function specialtyHandler(development: boolean) {
  const source = ts.createSourceFile("routes.ts",
    fs.readFileSync(path.join(__dirname, "../routes.ts"), "utf8"), ts.ScriptTarget.Latest, true);
  let callback: ts.Node | undefined;
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === "app.patch"
      && ts.isStringLiteral(node.arguments[0])
      && node.arguments[0].text === "/api/user/specialty-condition") {
      callback = node.arguments[node.arguments.length - 1];
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (!callback) throw new Error("Specialty condition route was not found.");
  const compiled = ts.transpileModule(callback.getText(source), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const dependencies = {
    db, users, eq, normalizeClinicalProtocols, PREGNANCY_CUSTOMER_AVAILABLE, PREGNANCY_PAUSE_MESSAGE, retainPregnancySupport,
    ConsumerOncologyError, SELF_SELECTABLE_SPECIALTY_CONDITIONS, saveConsumerSpecialtySupport, saveConsumerSpecialtyConditions,
    oncologySymptomPriorityEnabled: () => development,
    oncologyDisplayCopy,
    getPhysicianLockStatus,
    // If the old automatic lab merge returns, the expected explicit list fails.
    getLabDrivenConditions: async () => ["cardiac"],
  };
  return new Function(...Object.keys(dependencies), `return ${compiled}`)(...Object.values(dependencies));
}

function response() {
  return {
    statusCode: 200,
    body: undefined as any,
    status(code: number) { this.statusCode = code; return this; },
    json(body: any) { this.body = body; return this; },
  };
}

test("actual Development endpoint saves Mouth sensitivity with established legacy supports", async () => {
  let record: any = { conditions: ["therapeutic-support", "performance-nutrition"], context: null };
  const write = jest.fn(async (value: any) => {
    record = { conditions: value.specialtyConditions, context: value.oncologySupportContext };
  });
  const tx = {
    insert: () => ({ values: async () => undefined }),
    select: () => ({ from: () => ({ where: () => ({ limit: () => ({ for: async () => [record] }) }) }) }),
    update: () => ({ set: (value: any) => ({ where: () => write(value) }) }),
  };
  (db.transaction as jest.Mock).mockImplementation(async fn => fn(tx));
  const res = response();
  await specialtyHandler(true)({
    authUser: { id: "mock-subject" },
    body: { conditions: [...record.conditions, "oncology-support"], oncologySupport: { symptoms: ["mouth_sensitivity"] } },
  }, res);
  expect(res.statusCode).toBe(200);
  expect(res.body).toMatchObject({
    ok: true,
    specialtyConditions: ["therapeutic-support", "performance-nutrition", "oncology-support"],
    oncologySupportContext: { enabled: true, source: "self", symptoms: ["mouth_sensitivity"] },
  });
  expect(record.context).toEqual(res.body.oncologySupportContext);
  expect(write).toHaveBeenCalledTimes(1);
});

test("actual Development endpoint rejects newly requested legacy support without writing", async () => {
  const write = jest.fn();
  const tx = {
    insert: () => ({ values: async () => undefined }),
    select: () => ({ from: () => ({ where: () => ({ limit: () => ({ for: async () => [{ conditions: [], context: null }] }) }) }) }),
    update: () => ({ set: (value: any) => ({ where: () => write(value) }) }),
  };
  (db.transaction as jest.Mock).mockImplementation(async fn => fn(tx));
  const res = response();
  await specialtyHandler(true)({
    authUser: { id: "mock-subject" },
    body: { conditions: ["performance-nutrition", "oncology-support"], oncologySupport: { symptoms: ["mouth_sensitivity"] } },
  }, res);
  expect(res.statusCode).toBe(400);
  expect(res.body.error).toBe("invalid_specialty_condition");
  expect(write).not.toHaveBeenCalled();
});

test.each([true, false])(
  "oncology profile persistence works with development=%s",
  async development => {
    let record: any = {
      conditions: [],
      primaryCondition: null,
      context: null,
    };

    const write = jest.fn(async (value: any) => {
      record = {
        conditions: value.specialtyConditions,
        primaryCondition: value.specialtyCondition,
        context: value.oncologySupportContext,
      };
    });

    const tx = {
      insert: () => ({ values: async () => undefined }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => ({
              for: async () => [record],
            }),
          }),
        }),
      }),
      update: () => ({
        set: (value: any) => ({
          where: () => write(value),
        }),
      }),
    };

    (db.transaction as jest.Mock)
      .mockImplementation(async fn => fn(tx));

    const res = response();

    await specialtyHandler(development)({
      authUser: { id: "mock-subject" },
      body: {
        conditions: ["oncology-support"],
        oncologyEnabled: true,
        oncologySupport: {
          symptoms: ["mouth_sensitivity"],
          patientReported: {
            cancerLocations: ["breast"],
            treatmentStatus: "ongoing",
            reportedSymptoms: [
              "mouth_sensitivity",
              "dry_mouth",
            ],
          },
        },
      },
    }, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      specialtyConditions: ["oncology-support"],
      oncologySupportContext: {
        enabled: true,
        source: "self",
        locked: false,
        profileVersion: 2,
        symptoms: ["mouth_sensitivity"],
        patientReported: {
          cancerLocations: ["breast"],
          treatmentStatus: "ongoing",
          reportedSymptoms: [
            "mouth_sensitivity",
            "dry_mouth",
          ],
        },
      },
    });

    expect(record.context)
      .toEqual(res.body.oncologySupportContext);

    expect(write).toHaveBeenCalledTimes(1);
  },
);


describe("Production specialty saves with authoritative support retention", () => {
  beforeEach(() => {
    (getPhysicianLockStatus as jest.Mock).mockResolvedValue(false);
    (db.transaction as jest.Mock).mockReset();
  });

  function storedSubject(conditions = ["therapeutic-support", "performance-nutrition"], primaryCondition: string | null = null) {
    let record = {
      conditions, primaryCondition,
      context: {
        enabled: true, source: "self", locked: false,
        emphasis: { highProteinNutrientDensity: true },
        symptoms: ["mouth_sensitivity"], updatedAt: "2026-01-01T00:00:00.000Z",
      },
    };
    const write = jest.fn(async (value: any) => {
      record = {
        ...record, conditions: value.specialtyConditions,
        primaryCondition: value.specialtyCondition,
        ...(Object.prototype.hasOwnProperty.call(value, "oncologySupportContext") ? { context: value.oncologySupportContext } : {}),
      };
    });
    const lockedRead = jest.fn(async () => [record]);
    const audit = jest.fn(async () => undefined);
    const tx = {
      insert: () => ({ values: audit }),
      select: () => ({ from: () => ({ where: () => ({ limit: () => ({ for: lockedRead }) }) }) }),
      update: () => ({ set: (value: any) => ({ where: () => write(value) }) }),
    };
    (db.transaction as jest.Mock).mockImplementation(async fn => fn(tx));
    return { write, lockedRead, audit, current: () => record };
  }

  async function save(body: unknown) {
    const res = response();
    await specialtyHandler(false)({ authUser: { id: "mock-subject" }, body }, res);
    return res;
  }

  test.each(SELF_SELECTABLE_SPECIALTY_CONDITIONS.filter(condition =>
    condition !== "pregnancy-support" &&
    condition !== "alpha-gal-syndrome" &&
    condition !== "oncology-support",
  ))("saves and removes %s while retaining established supports and leaving Oncology context untouched", async condition => {
    const fixture = storedSubject();
    const oncology = structuredClone(fixture.current().context);
    const selected = await save({ conditions: [...fixture.current().conditions, condition] });
    expect(selected.statusCode).toBe(200);
    expect(selected.body.specialtyConditions).toEqual(["therapeutic-support", "performance-nutrition", condition]);
    expect(fixture.lockedRead).toHaveBeenCalled();
    const cleared = await save({ conditions: [] });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.body.specialtyConditions).toEqual(["therapeutic-support", "performance-nutrition"]);
    expect(fixture.current().context).toEqual(oncology);
    for (const [value] of fixture.write.mock.calls) expect(value).not.toHaveProperty("oncologySupportContext");
    expect(fixture.audit).toHaveBeenCalledTimes(2);
  });

  test("oncology omission preserves activation and explicit deactivation retains answers", async () => {
    const fixture = storedSubject();
    const selected = await save({
      conditions: [...fixture.current().conditions, "oncology-support"],
      oncologyEnabled: true,
    });

    expect(selected.statusCode).toBe(200);
    expect(fixture.current().context.enabled).toBe(true);

    const beforeOmission = structuredClone(fixture.current().context);
    const omitted = await save({ conditions: [] });

    expect(omitted.statusCode).toBe(200);
    expect(omitted.body.specialtyConditions).toContain("oncology-support");
    expect(fixture.current().context).toEqual(beforeOmission);

    const disabled = await save({
      conditions: [],
      oncologyEnabled: false,
    });

    expect(disabled.statusCode).toBe(200);
    expect(disabled.body.specialtyConditions).toEqual([
      "therapeutic-support", "performance-nutrition",
    ]);
    expect(fixture.current().context).toMatchObject({
      enabled: false,
      symptoms: beforeOmission.symptoms,
      emphasis: beforeOmission.emphasis,
      source: "self",
    });
  });

  test.each([{ condition: "renal" }, { condition: null }, { conditions: ["renal"] }, { conditions: [] }])(
    "preserves omitted supports including legacy primary-only storage: %j", async body => {
      const fixture = storedSubject(["performance-nutrition"], "therapeutic-support");
      const res = await save(body);
      expect(res.statusCode).toBe(200);
      expect(res.body.specialtyConditions).toEqual([
        ...(("condition" in body && body.condition === "renal") ||
          ("conditions" in body && body.conditions.includes("renal")) ? ["renal"] : []),
        "performance-nutrition", "therapeutic-support",
      ]);
      expect(fixture.current().primaryCondition).toBe(res.body.specialtyConditions[0]);
    },
  );

  test.each(["therapeutic-support", "performance-nutrition", "unknown-condition"])(
    "rejects new or stale client activation of %s without any write", async condition => {
      const fixture = storedSubject([]);
      for (const body of [{ conditions: ["renal", condition] }, { condition }]) {
        const res = await save(body);
        expect(res.statusCode).toBe(400);
        expect(res.body).toMatchObject({ error: "invalid_specialty_condition" });
      }
      expect(fixture.write).not.toHaveBeenCalled();
      expect(fixture.audit).not.toHaveBeenCalled();
    },
  );

  test("checks physician authority again before writing the locked row", async () => {
    const fixture = storedSubject();
    (getPhysicianLockStatus as jest.Mock).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const res = await save({ conditions: ["renal"] });
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toBe("clinical_review_required");
    expect(fixture.write).not.toHaveBeenCalled();
    expect(fixture.audit).not.toHaveBeenCalled();
  });

  test("retains the existing physician lock response before starting a transaction", async () => {
    const fixture = storedSubject();
    (getPhysicianLockStatus as jest.Mock).mockResolvedValue(true);
    const res = await save({ conditions: [] });
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toBe("physician_locked");
    expect(db.transaction).not.toHaveBeenCalled();
    expect(fixture.write).not.toHaveBeenCalled();
  });

  test("still requires Alpha-gal setup before activating the protocol", async () => {
    const fixture = storedSubject();
    const res = await save({ conditions: ["alpha-gal-syndrome"] });
    expect(res.statusCode).toBe(409);
    expect(res.body.error).toBe("alpha_gal_profile_required");
    expect(fixture.write).not.toHaveBeenCalled();
  });

  test("rejects malformed condition arrays without writing", async () => {
    const fixture = storedSubject();
    const res = await save({ conditions: "renal" });
    expect(res.statusCode).toBe(400);
    expect(fixture.write).not.toHaveBeenCalled();
  });

  test("keeps new Pregnancy activation paused without writing", async () => {
    const fixture = storedSubject();
    const res = await save({ conditions: ["pregnancy-support"] });
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe("pregnancy_coming_soon");
    expect(fixture.write).not.toHaveBeenCalled();
  });
});

describe("Consumer oncology API localization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getPhysicianLockStatus as jest.Mock).mockResolvedValue(false);
  });

  test.each([
    ["en", "Choose only valid oncology profile selections."],
    ["es", "Elige únicamente opciones válidas del perfil oncológico."],
  ])("localizes invalid activation for %s", async (language, message) => {
    const res = response();

    await specialtyHandler(false)({
      authUser: { id: "mock-subject", preferredLanguage: language },
      body: { conditions: [], oncologyEnabled: "invalid" },
    }, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: "invalid_oncology_selection",
      message,
    });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  test.each([
    ["en", "Choose known cancer locations or Not sure, not both."],
    ["es", "Elige las ubicaciones conocidas del cáncer o No estoy seguro, pero no ambas opciones."],
  ])("localizes conflicting cancer locations for %s", async (language, message) => {
    const res = response();

    await specialtyHandler(false)({
      authUser: { id: "mock-subject", preferredLanguage: language },
      body: {
        conditions: ["oncology-support"],
        oncologySupport: {
          patientReported: { cancerLocations: ["breast", "unknown"] },
        },
      },
    }, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: "invalid_oncology_profile",
      message,
    });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  test.each([
    ["en", "Oncology symptom selections must agree."],
    ["es", "Las selecciones de síntomas oncológicos deben coincidir."],
  ])("localizes conflicting symptoms for %s", async (language, message) => {
    const res = response();

    await specialtyHandler(false)({
      authUser: { id: "mock-subject", preferredLanguage: language },
      body: {
        conditions: ["oncology-support"],
        oncologySupport: {
          symptoms: ["nausea"],
          patientReported: { reportedSymptoms: ["dry_mouth"] },
        },
      },
    }, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: "invalid_oncology_profile",
      message,
    });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  test.each([
    ["en", "Your protocol is controlled by your physician and cannot be changed here."],
    ["es", "Tu médico controla tu protocolo y no puedes modificarlo aquí."],
  ])("localizes physician restrictions for %s", async (language, message) => {
    (getPhysicianLockStatus as jest.Mock).mockResolvedValue(true);

    const res = response();

    await specialtyHandler(false)({
      authUser: { id: "mock-subject", preferredLanguage: language },
      body: { conditions: ["oncology-support"] },
    }, res);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({
      error: "physician_locked",
      message,
    });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  test.each([
    ["auto", "es", "Elige únicamente opciones válidas del perfil oncológico."],
    ["auto", "en", "Choose only valid oncology profile selections."],
    ["auto", "es-MX", "Elige únicamente opciones válidas del perfil oncológico."],
    ["auto", "fr", "Choose only valid oncology profile selections."],
    ["en", "es", "Choose only valid oncology profile selections."],
    ["es", "en", "Elige únicamente opciones válidas del perfil oncológico."],
  ])("resolves preference %s with request language %s", async (preference, header, message) => {
    const res = response();

    await new Promise<void>((resolve, reject) => {
      requestLanguageContext(
        { headers: { "x-mpm-ui-language": header } },
        res,
        () => {
          Promise.resolve(specialtyHandler(false)({
            authUser: {
              id: "mock-subject",
              preferredLanguage: preference,
            },
            body: { conditions: [], oncologyEnabled: "invalid" },
          }, res)).then(() => resolve(), reject);
        },
      );
    });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: "invalid_oncology_selection",
      message,
    });
    expect(db.transaction).not.toHaveBeenCalled();
  });
});

describe("Localized historical oncology record protection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getPhysicianLockStatus as jest.Mock).mockResolvedValue(false);
  });

  test.each([
    ["en", "conflict", "Stored oncology symptom selections require reconciliation."],
    ["es", "conflict", "Es necesario resolver las discrepancias entre los síntomas oncológicos guardados."],
    ["en", "invalid", "Stored oncology information requires review before editing."],
    ["es", "invalid", "La información oncológica guardada debe revisarse antes de editarla."],
  ])("protects historical records in %s for %s", async (language, kind, message) => {
    const record = {
      conditions: ["oncology-support"],
      primaryCondition: "oncology-support",
      context: {
        enabled: true,
        source: "self",
        locked: false,
        symptoms: ["nausea"],
        emphasis: { highProteinNutrientDensity: true },
        profileVersion: 2,
        patientReported: kind === "conflict"
          ? { reportedSymptoms: ["dry_mouth"] }
          : { diseaseStatus: "invalid-historical-value" },
      },
    };

    const before = structuredClone(record);
    const write = jest.fn();
    const audit = jest.fn();

    const tx = {
      insert: () => ({ values: audit }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => ({
              for: async () => [record],
            }),
          }),
        }),
      }),
      update: () => ({
        set: (value: any) => ({
          where: () => write(value),
        }),
      }),
    };

    (db.transaction as jest.Mock)
      .mockImplementation(async fn => fn(tx));

    const res = response();

    await specialtyHandler(false)({
      authUser: {
        id: "mock-subject",
        preferredLanguage: language,
      },
      body: {
        conditions: ["oncology-support"],
        oncologySupport: {
          patientReported: { treatmentStatus: "ongoing" },
        },
      },
    }, res);

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({
      error: "clinical_review_required",
      message,
    });
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(write).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
    expect(record).toEqual(before);
  });
});

describe("Former physician oncology removal", () => {
  function removalHandler() {
    const source = ts.createSourceFile(
      "routes.ts",
      fs.readFileSync(path.join(__dirname, "../routes.ts"), "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    let callback: ts.Node | undefined;

    function visit(node: ts.Node) {
      if (
        ts.isCallExpression(node) &&
        node.expression.getText(source) === "app.delete" &&
        ts.isStringLiteral(node.arguments[0]) &&
        node.arguments[0].text === "/api/user/physician-protocol/oncology"
      ) {
        callback = node.arguments[node.arguments.length - 1];
      }
      ts.forEachChild(node, visit);
    }

    visit(source);
    if (!callback) throw new Error("Oncology removal route not found.");

    const compiled = ts.transpileModule(callback.getText(source), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText;

    const dependencies = {
      db,
      users,
      eq,
      and: require("drizzle-orm").and,
      sql: require("drizzle-orm").sql,
      clientLinks: require("../db/schema/procare").clientLinks,
      studioMemberships: require("../db/schema/studio").studioMemberships,
      careTeamMember: require("../db/schema/careTeam").careTeamMember,
      retireOncologyPhysicianAuthority:
        require("../../shared/oncologyOwnership").retireOncologyPhysicianAuthority,
      oncologyDisplayCopy,
    };

    return new Function(
      ...Object.keys(dependencies),
      `return ${compiled}`,
    )(...Object.values(dependencies));
  }

  function setup(options: {
    isProCare?: boolean;
    relationship?: string;
    context?: any;
    missingUser?: boolean;
  } = {}) {
    const patientReported = {
      cancerLocations: ["breast"],
      treatmentStatus: "ongoing",
      reportedSymptoms: ["fatigue_low_prep", "dry_mouth"],
    };

    const record = {
      isProCare: options.isProCare ?? false,
      context: options.context === undefined ? {
        enabled: true,
        source: "physician",
        locked: true,
        updatedBy: "physician-1",
        ownerName: "Former physician",
        symptoms: ["nausea"],
        emphasis: { highProteinNutrientDensity: true },
        profileVersion: 2,
        patientReported,
      } : options.context,
    };

    const write = jest.fn(async (value: any) => {
      record.context = value.oncologySupportContext;
    });

    const execute = jest.fn(async () => undefined);
    const rowLock = jest.fn();

    const tx = {
      execute,
      select: () => ({
        from: (table: any) => {
          const relationships = {
            links: require("../db/schema/procare").clientLinks,
            memberships: require("../db/schema/studio").studioMemberships,
            careTeam: require("../db/schema/careTeam").careTeamMember,
          };

          return {
            where: () => ({
              for: (mode: string) => {
                rowLock(mode);
                return {
                  limit: async () => options.missingUser ? [] : [record],
                };
              },
              limit: async () =>
                options.relationship &&
                table === relationships[options.relationship as keyof typeof relationships]
                  ? [{ id: "active-relationship" }]
                  : [],
            }),
          };
        },
      }),
      update: () => ({
        set: (value: any) => ({
          where: () => write(value),
        }),
      }),
    };

    (db.transaction as jest.Mock).mockImplementation(async fn => fn(tx));

    return { record, patientReported, write, execute, rowLock };
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("retires physician authority without losing patient history", async () => {
    const state = setup();
    const res = response();

    await removalHandler()({
      authUser: { id: "mock-subject", preferredLanguage: "en" },
    }, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(state.write).toHaveBeenCalledTimes(1);
    expect(state.execute).toHaveBeenCalledTimes(1);
    expect(state.rowLock).toHaveBeenCalledWith("update");

    expect(state.record.context).toMatchObject({
      enabled: false,
      source: "self",
      locked: false,
      updatedBy: null,
      ownerName: null,
      symptoms: ["fatigue_low_prep"],
      emphasis: { highProteinNutrientDensity: false },
      patientReported: state.patientReported,
      profileVersion: 2,
    });
  });

  test.each(["links", "memberships", "careTeam"])(
    "blocks removal while active %s remain",
    async relationship => {
      const state = setup({ relationship });
      const before = structuredClone(state.record);
      const res = response();

      await removalHandler()({
        authUser: { id: "mock-subject", preferredLanguage: "en" },
      }, res);

      expect(res.statusCode).toBe(403);
      expect(res.body.error).toBe("PHYSICIAN_LOCKED");
      expect(state.write).not.toHaveBeenCalled();
      expect(state.record).toEqual(before);
    },
  );

  test.each([
    ["en", "Your oncology support is managed by your care team."],
    ["es", "Tu equipo de atención médica administra tu apoyo oncológico."],
  ])("protects active ProCare ownership in %s", async (language, message) => {
    const state = setup({ isProCare: true });
    const res = response();

    await removalHandler()({
      authUser: { id: "mock-subject", preferredLanguage: language },
    }, res);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({
      error: "PHYSICIAN_LOCKED",
      message,
    });
    expect(state.write).not.toHaveBeenCalled();
  });

  test.each([
    ["en", "Your oncology ownership could not be verified."],
    ["es", "No se pudo verificar quién administra tu apoyo oncológico."],
  ])("rejects missing physician ownership in %s", async (language, message) => {
    const state = setup({
      context: { enabled: true, source: "physician", locked: true },
    });
    const res = response();

    await removalHandler()({
      authUser: { id: "mock-subject", preferredLanguage: language },
    }, res);

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({
      error: "unverified_oncology_owner",
      message,
    });
    expect(state.write).not.toHaveBeenCalled();
  });

  test("repeat removal preserves the retired patient record", async () => {
    const state = setup();
    const request = {
      authUser: { id: "mock-subject", preferredLanguage: "en" },
    };

    await removalHandler()(request, response());
    const retired = structuredClone(state.record);
    const res = response();

    await removalHandler()(request, res);

    expect(res.statusCode).toBe(200);
    expect(state.write).toHaveBeenCalledTimes(1);
    expect(state.record).toEqual(retired);
  });

  test("does not delete an existing self-managed profile", async () => {
    const state = setup({
      context: { enabled: true, source: "self", locked: false },
    });
    const before = structuredClone(state.record);
    const res = response();

    await removalHandler()({
      authUser: { id: "mock-subject" },
    }, res);

    expect(res.statusCode).toBe(200);
    expect(state.write).not.toHaveBeenCalled();
    expect(state.record).toEqual(before);
  });

  test("returns not found without writing for a missing account", async () => {
    const state = setup({ missingUser: true });
    const res = response();

    await removalHandler()({
      authUser: { id: "mock-subject" },
    }, res);

    expect(res.statusCode).toBe(404);
    expect(state.write).not.toHaveBeenCalled();
  });

  test("fails closed when relationship verification fails", async () => {
    (db.transaction as jest.Mock).mockRejectedValueOnce(
      new Error("Simulated database failure"),
    );
    const res = response();

    await removalHandler()({
      authUser: { id: "mock-subject", preferredLanguage: "es" },
    }, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      error: "update_failed",
      message: "No se pudo actualizar la información de apoyo oncológico.",
    });
  });
});
