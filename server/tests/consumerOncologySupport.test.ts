jest.mock("../db", () => ({ db: { transaction: jest.fn() } }));
jest.mock("../services/labProtocolOwnership", () => ({ getPhysicianLockStatus: jest.fn(async () => false) }));
import { db } from "../db";
import { consumerOncologyUpdate, parseConsumerOncologyInput, saveConsumerSpecialtySupport, resolveConsumerSpecialtyConditions } from "../services/consumerOncologySupport";
import { persistOnboardingHealthInformation } from "../../client/src/lib/onboardingHealthPersistence";

const userId = "test-subject";
const self = {
  enabled: true, symptoms: ["mouth_sensitivity", "nausea"] as any[],
  emphasis: { highProteinNutrientDensity: false },
  source: "self" as const, locked: false, ownerName: null, updatedBy: userId, updatedAt: null,
};

describe("consumer authoritative oncology save", () => {
  test.each([[[]], [["pregnancy-support"]]])(
    "retains saved Pregnancy and its records during unrelated saves, including primary-only storage: %j",
    async conditions => {
      const pregnancy = {
        pregnancyStage: "breastfeeding", pregnancyDueDate: "2026-01-01",
        pregnancySupportContext: { symptoms: ["fatigue"], isBreastfeeding: true },
        medicalConditions: ["hypothyroid"],
      };
      const record = { context: null, conditions, primaryCondition: "pregnancy-support" };
      let savedRecord: any = { ...pregnancy };
      const tx = {
        insert: () => ({ values: async () => undefined }),
        select: () => ({ from: () => ({ where: () => ({ limit: () => ({ for: async () => [record] }) }) }) }),
        update: () => ({ set: (value: any) => ({ where: async () => { savedRecord = { ...savedRecord, ...value }; } }) }),
      };
      (db.transaction as jest.Mock).mockImplementation(async fn => fn(tx));
      await saveConsumerSpecialtySupport(userId, ["renal"], undefined);
      expect(savedRecord.specialtyConditions).toEqual(["renal", "pregnancy-support"]);
      for (const [key, value] of Object.entries(pregnancy)) expect(savedRecord[key]).toEqual(value);
    },
  );
  test("established support settings survive unrelated oncology selections and omission", () => {
    const stored = ["therapeutic-support", "performance-nutrition"];
    expect(resolveConsumerSpecialtyConditions([...stored, "oncology-support"], stored))
      .toEqual([...stored, "oncology-support"]);
    expect(resolveConsumerSpecialtyConditions(["oncology-support"], stored))
      .toEqual(["oncology-support", ...stored]);
  });
  test("legacy support settings cannot be newly activated, and unknown conditions stay rejected", () => {
    for (const condition of ["therapeutic-support", "performance-nutrition", "unknown-condition", ""]) {
      expect(() => resolveConsumerSpecialtyConditions([condition, "oncology-support"], [])).toThrow();
    }
  });
  test("mouth sensitivity saves atomically alongside the existing retained settings", async () => {
    let record: any = { context: null, conditions: ["therapeutic-support", "performance-nutrition"] };
    const write = jest.fn(async (value: any) => {
      record = {
        ...record,
        conditions: value.specialtyConditions,
        ...(Object.prototype.hasOwnProperty.call(value, "oncologySupportContext")
          ? { context: value.oncologySupportContext }
          : {}),
      };
    });
    const tx = {
      insert: () => ({ values: async () => undefined }),
      select: () => ({ from: () => ({ where: () => ({ limit: () => ({ for: async () => [record] }) }) }) }),
      update: () => ({ set: (value: any) => ({ where: () => write(value) }) }),
    };
    (db.transaction as jest.Mock).mockImplementation(async fn => fn(tx));
    const saved = await saveConsumerSpecialtySupport(userId,
      ["therapeutic-support", "performance-nutrition", "oncology-support"],
      { symptoms: ["mouth_sensitivity"] });
    expect(saved.context).toMatchObject({ enabled: true, symptoms: ["mouth_sensitivity"], source: "self" });
    expect(saved.conditions).toEqual(record.conditions);
    expect(record.conditions).toEqual(["therapeutic-support", "performance-nutrition", "oncology-support"]);
    await saveConsumerSpecialtySupport(userId, [], undefined, false);
    expect(record.conditions).toEqual(["therapeutic-support", "performance-nutrition"]);
    expect(record.context).toMatchObject({ enabled: false, symptoms: ["mouth_sensitivity"] });
    write.mockClear();
    // A stale client cannot reactivate a support removed by its authoritative owner.
    record.conditions = [];
    await expect(saveConsumerSpecialtySupport(userId, ["performance-nutrition"], undefined)).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
  });
  test("ON and multiple symptoms create a self-owned canonical context", () => {
    const value = consumerOncologyUpdate(null, ["oncology-support"], { symptoms: ["low_appetite", "nausea", "low_appetite"] }, userId);
    expect(value).toMatchObject({ enabled: true, source: "self", locked: false, symptoms: ["low_appetite", "nausea"] });
  });
  test("None currently is [], not a stored sixth symptom", () => {
    expect(consumerOncologyUpdate(self, ["oncology-support"], { symptoms: [] }, userId)?.symptoms).toEqual([]);
    expect(() => parseConsumerOncologyInput({ symptoms: ["none"] })).toThrow();
  });
  test("OFF retains answers and re-enabling restores them", () => {
    const off = consumerOncologyUpdate(self, [], undefined, userId)!;
    expect(off.enabled).toBe(false);
    expect(off.symptoms).toEqual(self.symptoms);
    const on = consumerOncologyUpdate(off, ["oncology-support"], undefined, userId)!;
    expect(on).toMatchObject({ enabled: true, symptoms: self.symptoms, emphasis: self.emphasis });
  });
  test("cannot submit ownership, emphasis, locked flags, or unknown symptoms", () => {
    for (const input of [{ symptoms: ["headache"] }, { symptoms: [], source: "self" }, { symptoms: [], locked: false }, { symptoms: [], emphasis: {} }]) {
      expect(() => parseConsumerOncologyInput(input)).toThrow();
    }
  });
  test.each([true, false])("physician source is protected even when locked=%s", locked => {
    const physician = { ...self, source: "physician" as const, locked };
    expect(() => consumerOncologyUpdate(physician, ["oncology-support"], { symptoms: [] }, userId)).toThrow("care team");
    expect(() => consumerOncologyUpdate(physician, [], undefined, userId)).toThrow("care team");
    expect(consumerOncologyUpdate(physician, ["oncology-support", "renal"], undefined, userId)).toBe(physician);
  });
  test("locked or unverified ownership never becomes self-owned", () => {
    expect(() => consumerOncologyUpdate({ ...self, locked: true }, [], undefined, userId)).toThrow();
    expect(() => consumerOncologyUpdate({ ...self, source: undefined } as any, ["oncology-support"], { symptoms: [] }, userId)).toThrow();
  });
  test("real frontend save contract → transactional writer → reload → central refresh", async () => {
    let record: any = null;
    const writes: any[] = [];
    const lockedRead = jest.fn(async () => [{ context: record }]);
    const tx = {
      insert: () => ({ values: async () => undefined }),
      select: () => ({ from: () => ({ where: () => ({ limit: () => ({ for: lockedRead }) }) }) }),
      update: () => ({ set: (value: any) => ({ where: async () => { writes.push(value);
          if (Object.prototype.hasOwnProperty.call(value, "oncologySupportContext")) {
            record = value.oncologySupportContext;
          } } }) }),
    };
    (db.transaction as jest.Mock).mockImplementation(async fn => fn(tx));
    const refreshUser = jest.fn(async () => ({ oncologySupportContext: record }));
    const patch = jest.fn(async (_path: string, body: any) => {
      await saveConsumerSpecialtySupport(userId, body.conditions, body.oncologySupport, body.oncologyEnabled);
      return { ok: true };
    });
    await persistOnboardingHealthInformation({
      medicalConditions: ["None"], specialtyConditions: ["oncology-support"], thyroidType: null,
      oncologySupport: { symptoms: ["gi_sensitivity", "fatigue_low_prep"] },
      saveMedical: async () => {}, patch, refreshUser,
    });
    expect(lockedRead).toHaveBeenCalledWith("update");
    expect(writes[0]).toMatchObject({ specialtyCondition: "oncology-support", specialtyConditions: ["oncology-support"] });
    expect(record.symptoms).toEqual(["gi_sensitivity", "fatigue_low_prep"]);
    expect(refreshUser).toHaveBeenCalledTimes(1);
    await saveConsumerSpecialtySupport(userId, [], undefined, false);
    expect(record.enabled).toBe(false);
    await saveConsumerSpecialtySupport(userId, ["oncology-support"], undefined);
    expect(record).toMatchObject({ enabled: true, symptoms: ["gi_sensitivity", "fatigue_low_prep"] });
  });
  test("owned unchanged onboarding does not submit a prohibited specialty write", async () => {
    const patch = jest.fn();
    await persistOnboardingHealthInformation({
      medicalConditions: ["None"], specialtyConditions: ["oncology-support"], thyroidType: null,
      saveMedical: async () => {}, patch, skipUnchangedOwnedSpecialty: true,
    });
    expect(patch).not.toHaveBeenCalled();
  });
});


describe("Expanded oncology profile persistence", () => {
  const createProfile = () => consumerOncologyUpdate(
    null,
    ["oncology-support"],
    {
      symptoms: ["nausea"],
      patientReported: {
        cancerLocations: ["breast"],
        diseaseStatus: "active_disease",
        treatmentStatus: "ongoing",
        treatmentModalities: ["chemotherapy"],
        reportedSymptoms: ["nausea", "dry_mouth"],
        nutritionConcerns: ["reduced_food_intake"],
        hydrationConcerns: ["reduced_fluid_intake"],
        immuneStatus: "unknown",
      },
    },
    userId,
  )!;

  test("creates an expanded self-owned version 2 profile", () => {
    const profile = createProfile();

    expect(profile).toMatchObject({
      enabled: true,
      source: "self",
      locked: false,
      profileVersion: 2,
      symptoms: ["nausea"],
      patientReported: {
        cancerLocations: ["breast"],
        treatmentModalities: ["chemotherapy"],
      },
    });
  });

  test("partial updates preserve unanswered fields", () => {
    const previous = createProfile();

    const updated = consumerOncologyUpdate(
      previous,
      ["oncology-support"],
      { patientReported: { diseaseStatus: "remission" } },
      userId,
    );

    expect(updated?.patientReported).toEqual({
      ...previous.patientReported,
      diseaseStatus: "remission",
    });
  });

  test("legacy clients cannot erase expanded profile data", () => {
    const previous = createProfile();

    const updated = consumerOncologyUpdate(
      previous,
      ["oncology-support"],
      { symptoms: ["low_appetite"] },
      userId,
    );

    expect(updated?.symptoms).toEqual(["low_appetite"]);
    expect(updated?.patientReported).toEqual(previous.patientReported);
    expect(updated?.profileVersion).toBe(2);
  });

  test("explicit empty arrays clear only the selected field", () => {
    const previous = createProfile();

    const updated = consumerOncologyUpdate(
      previous,
      ["oncology-support"],
      { patientReported: { hydrationConcerns: [] } },
      userId,
    );

    expect(updated?.patientReported).toEqual({
      ...previous.patientReported,
      hydrationConcerns: [],
    });
  });

  test("disabling and re-enabling retains expanded information", () => {
    const previous = createProfile();

    const off = consumerOncologyUpdate(
      previous, [], undefined, userId,
    )!;

    expect(off.enabled).toBe(false);
    expect(off.patientReported).toEqual(previous.patientReported);

    const on = consumerOncologyUpdate(
      off, ["oncology-support"], undefined, userId,
    )!;

    expect(on.enabled).toBe(true);
    expect(on.patientReported).toEqual(previous.patientReported);
  });

  test("legacy records upgrade without losing existing symptoms", () => {
    const updated = consumerOncologyUpdate(
      self,
      ["oncology-support"],
      { patientReported: { diseaseStatus: "remission" } },
      userId,
    );

    expect(updated?.symptoms).toEqual(self.symptoms);
    expect(updated?.emphasis).toEqual(self.emphasis);
    expect(updated?.profileVersion).toBe(2);
    expect(updated?.patientReported).toEqual({
      diseaseStatus: "remission",
    });
  });

  test("patient information does not independently activate oncology", () => {
    const updated = consumerOncologyUpdate(
      null,
      [],
      { patientReported: { diseaseStatus: "remission" } },
      userId,
    );

    expect(updated?.enabled).toBe(false);
    expect(updated?.patientReported?.diseaseStatus).toBe("remission");
  });

  test.each([true, false])(
    "physician ownership remains protected when locked=%s",
    locked => {
      const previous = {
        ...createProfile(),
        source: "physician" as const,
        locked,
      };

      expect(() => consumerOncologyUpdate(
        previous,
        ["oncology-support"],
        { patientReported: { diseaseStatus: "remission" } },
        userId,
      )).toThrow("care team");
    },
  );

  test.each([
    { patientReported: { source: "physician" } },
    { patientReported: { locked: false } },
    { patientReported: { prescribedFluidMl: 3000 } },
    { patientReported: { treatmentStatus: "invalid" } },
    { patientReported: null },
    { patientReported: {}, profileVersion: 2 },
    { patientReported: {}, enabled: true },
  ])("rejects unauthorized or invalid payload: %j", input => {
    expect(() => parseConsumerOncologyInput(input)).toThrow();
  });
});

describe("Expanded oncology transactional persistence", () => {
  function setupTransaction(initialContext: any = null) {
    let record = {
      context: initialContext,
      conditions: initialContext?.enabled
        ? ["oncology-support"]
        : [],
      primaryCondition: initialContext?.enabled
        ? "oncology-support"
        : null,
    };

    const lockedRead = jest.fn(async () => [
      JSON.parse(JSON.stringify(record)),
    ]);

    const write = jest.fn(async (value: any) => {
      record = JSON.parse(JSON.stringify({
        ...record,
        ...(Object.prototype.hasOwnProperty.call(value, "oncologySupportContext")
          ? { context: value.oncologySupportContext }
          : {}),
        conditions: value.specialtyConditions,
        primaryCondition: value.specialtyCondition,
      }));
    });

    const tx = {
      insert: () => ({
        values: async () => undefined,
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => ({
              for: lockedRead,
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

    return {
      lockedRead,
      write,
      reload: () => JSON.parse(JSON.stringify(record)),
    };
  }

  test("expanded profile survives serialized writes and reloads", async () => {
    const store = setupTransaction();

    const patientReported = {
      cancerLocations: ["colorectal"],
      diseaseStatus: "active_disease",
      treatmentStatus: "ongoing",
      treatmentModalities: ["chemotherapy", "radiation"],
      reportedSymptoms: ["nausea", "diarrhea"],
      nutritionConcerns: ["reduced_food_intake"],
      hydrationConcerns: ["reported_fluid_losses"],
      immuneStatus: "unknown",
    };

    await saveConsumerSpecialtySupport(
      userId,
      ["oncology-support"],
      {
        symptoms: ["nausea", "gi_sensitivity"],
        patientReported,
      },
    );

    expect(store.lockedRead).toHaveBeenCalledWith("update");

    expect(store.reload().context).toMatchObject({
      enabled: true,
      profileVersion: 2,
      source: "self",
      patientReported,
    });

    await saveConsumerSpecialtySupport(
      userId,
      ["oncology-support"],
      {
        patientReported: {
          diseaseStatus: "remission",
          treatmentStatus: "completed",
        },
      },
    );

    const expectedProfile = {
      ...patientReported,
      diseaseStatus: "remission",
      treatmentStatus: "completed",
    };

    expect(store.reload().context.patientReported)
      .toEqual(expectedProfile);

    await saveConsumerSpecialtySupport(
      userId,
      ["oncology-support"],
      { symptoms: ["low_appetite"] },
    );

    expect(store.reload().context.patientReported)
      .toEqual(expectedProfile);

    const beforeOmission = store.reload();

    await saveConsumerSpecialtySupport(
      userId, [], undefined,
    );

    expect(store.reload()).toEqual(beforeOmission);

    await saveConsumerSpecialtySupport(
      userId, [], undefined, false,
    );

    expect(store.reload().context.enabled).toBe(false);
    expect(store.reload().conditions).toEqual([]);
    expect(store.reload().context.patientReported)
      .toEqual(expectedProfile);

    await saveConsumerSpecialtySupport(
      userId, ["oncology-support"], undefined,
    );

    expect(store.reload().context.enabled).toBe(true);
    expect(store.reload().context.patientReported)
      .toEqual(expectedProfile);
    expect(store.reload().context.symptoms)
      .toEqual(["low_appetite"]);

    expect(store.write).toHaveBeenCalledTimes(6);
  });

  test("invalid expanded information never reaches database writes", async () => {
    const store = setupTransaction(self);

    await expect(saveConsumerSpecialtySupport(
      userId,
      ["oncology-support"],
      {
        patientReported: {
          source: "physician",
          prescribedFluidMl: 3000,
        },
      },
    )).rejects.toThrow();

    expect(store.write).not.toHaveBeenCalled();
    expect(store.reload().context).toEqual(self);
  });

  test("physician-owned information cannot be overwritten", async () => {
    const physician = {
      ...self,
      source: "physician",
      locked: true,
      profileVersion: 2,
      patientReported: {
        diseaseStatus: "active_disease",
        treatmentStatus: "ongoing",
      },
    };

    const store = setupTransaction(physician);

    await expect(saveConsumerSpecialtySupport(
      userId,
      ["oncology-support"],
      {
        patientReported: {
          diseaseStatus: "remission",
        },
      },
    )).rejects.toThrow("care team");

    expect(store.write).not.toHaveBeenCalled();
    expect(store.reload().context).toEqual(physician);
  });
});
