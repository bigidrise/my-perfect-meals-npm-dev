import { persistOnboardingHealthInformation } from "../onboardingHealthPersistence";

describe("onboarding health writes", () => {
  it.each([true, false])("awaits an explicit current-use answer (%s) through its separate writer", async currentGlp1Use => {
    const saveCurrentGlp1Use = jest.fn().mockResolvedValue(undefined);
    await persistOnboardingHealthInformation({
      medicalConditions: ["glp1"], specialtyConditions: [], thyroidType: null,
      currentGlp1Use, saveCurrentGlp1Use, saveMedical: async () => {},
      patch: async () => ({ ok: true }),
    });
    expect(saveCurrentGlp1Use).toHaveBeenCalledWith(currentGlp1Use);
  });
  it("does not activate from restored legacy GLP-1 conditions alone", async () => {
    const saveCurrentGlp1Use = jest.fn();
    await persistOnboardingHealthInformation({
      medicalConditions: ["glp1"], specialtyConditions: [], thyroidType: null,
      saveCurrentGlp1Use, saveMedical: async () => {}, patch: async () => ({ ok: true }),
    });
    expect(saveCurrentGlp1Use).not.toHaveBeenCalled();
  });
  it("does not report successful onboarding when the explicit medication write fails", async () => {
    await expect(persistOnboardingHealthInformation({
      medicalConditions: ["glp1"], specialtyConditions: [], thyroidType: null,
      currentGlp1Use: true, saveCurrentGlp1Use: async () => { throw new Error("save failed"); },
      saveMedical: async () => {}, patch: async () => ({ ok: true }),
    })).rejects.toThrow("save failed");
  });
  const base = {
    medicalConditions: ["glp1"],
    specialtyConditions: ["thyroid-support"],
    thyroidType: "hashimotos" as const,
  };

  it("waits for both specialty and subtype writes before declaring success", async () => {
    const order: string[] = [];
    const saveMedical = jest.fn(async () => { order.push("medical"); });
    const patch = jest.fn(async (path: string) => {
      order.push(path);
      return { ok: true };
    });
    await persistOnboardingHealthInformation({ ...base, saveMedical, patch });
    expect(order).toEqual([
      "medical", "/api/user/specialty-condition", "/api/user/thyroid-type",
    ]);
    expect(patch).toHaveBeenCalledWith("/api/user/specialty-condition", { conditions: ["thyroid-support"] });
    expect(patch).toHaveBeenCalledWith("/api/user/thyroid-type", { thyroidType: "hashimotos" });
  });

  it("rejects failed specialty writes rather than advancing to the next step", async () => {
    const patch = jest.fn(async () => ({ ok: false }));
    await expect(persistOnboardingHealthInformation({
      ...base, saveMedical: async () => {}, patch,
    })).rejects.toThrow("Could not save your health information");
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it("rejects failed thyroid writes and sends an empty selection when clearing specialties", async () => {
    await expect(persistOnboardingHealthInformation({
      ...base, saveMedical: async () => {},
      patch: jest.fn().mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false }),
    })).rejects.toThrow("Could not save your thyroid information");

    const patch = jest.fn(async () => ({ ok: true }));
    await persistOnboardingHealthInformation({
      ...base, specialtyConditions: [], saveMedical: async () => {}, patch,
    });
    expect(patch).toHaveBeenCalledWith("/api/user/specialty-condition", { conditions: [] });
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it("continues sending existing self-selected clinical conditions through the original specialty path", async () => {
    const conditions = [
      "cardiac", "renal", "liver-support", "liver-disease", "oncology-support",
      "thyroid-support", "hashimotos", "hypothyroid", "hyperthyroid",
      "hormone-optimization", "menopause", "perimenopause", "metabolic-recovery",
    ];
    const patch = jest.fn(async () => ({ ok: true }));
    await persistOnboardingHealthInformation({
      medicalConditions: [], specialtyConditions: conditions, thyroidType: null,
      saveMedical: async () => {}, patch,
    });
    expect(patch).toHaveBeenCalledWith("/api/user/specialty-condition", { conditions });
  });
});

describe("oncology post-save synchronization", () => {
  const base = {
    medicalConditions: [],
    specialtyConditions: ["oncology-support"],
    thyroidType: null,
    saveMedical: async () => {},
  };

  it.each([true, false])(
    "refreshes after explicit oncology activation state %s",
    async oncologyEnabled => {
      const order: string[] = [];
      const specialtyConditions = oncologyEnabled ? ["oncology-support"] : [];
      const patch = jest.fn(async () => {
        order.push("write");
        return { ok: true };
      });
      const refreshUser = jest.fn(async () => {
        order.push("refresh");
      });

      await persistOnboardingHealthInformation({
        ...base, specialtyConditions, oncologyEnabled, patch, refreshUser,
      });

      expect(patch).toHaveBeenCalledWith("/api/user/specialty-condition", {
        conditions: specialtyConditions, oncologyEnabled,
      });
      expect(refreshUser).toHaveBeenCalledTimes(1);
      expect(order).toEqual(["write", "refresh"]);
    },
  );

  it("persists expanded oncology profile changes before refreshing", async () => {
    const oncologySupport = {
      patientReported: { treatmentStatus: "ongoing" as const },
    };
    const patch = jest.fn().mockResolvedValue({ ok: true });
    const refreshUser = jest.fn().mockResolvedValue(undefined);

    await persistOnboardingHealthInformation({
      ...base, oncologySupport, patch, refreshUser,
    });

    expect(patch).toHaveBeenCalledWith("/api/user/specialty-condition", {
      conditions: base.specialtyConditions, oncologySupport,
    });
    expect(refreshUser).toHaveBeenCalledTimes(1);
    expect(patch.mock.invocationCallOrder[0])
      .toBeLessThan(refreshUser.mock.invocationCallOrder[0]);
  });

  it("does not refresh after a rejected specialty write", async () => {
    const refreshUser = jest.fn();

    await expect(persistOnboardingHealthInformation({
      ...base, oncologyEnabled: true, refreshUser,
      patch: async () => ({ ok: false }),
    })).rejects.toThrow("Could not save your health information");

    expect(refreshUser).not.toHaveBeenCalled();
  });

  it("distinguishes a successful write from a failed refresh", async () => {
    const patch = jest.fn().mockResolvedValue({ ok: true });
    const refreshUser = jest.fn().mockRejectedValue(new Error("network"));

    await expect(persistOnboardingHealthInformation({
      ...base, oncologyEnabled: true, patch, refreshUser,
    })).rejects.toThrow(
      "Your health choices were saved, but could not be refreshed. Please reload to confirm them.",
    );

    expect(patch).toHaveBeenCalledTimes(1);
    expect(refreshUser).toHaveBeenCalledTimes(1);
  });

  it("requires refresh confirmation for explicit oncology changes", async () => {
    await expect(persistOnboardingHealthInformation({
      ...base, oncologyEnabled: true,
      patch: async () => ({ ok: true }),
    })).rejects.toThrow("Your health choices were saved, but could not be refreshed");
  });

  it("does not require oncology refresh for unrelated health changes", async () => {
    const refreshUser = jest.fn();

    await persistOnboardingHealthInformation({
      ...base, specialtyConditions: ["cardiac"], refreshUser,
      patch: async () => ({ ok: true }),
    });

    expect(refreshUser).not.toHaveBeenCalled();
  });

  it("preserves unchanged provider-owned specialty settings", async () => {
    const patch = jest.fn();
    const refreshUser = jest.fn();

    await persistOnboardingHealthInformation({
      ...base, skipUnchangedOwnedSpecialty: true, patch, refreshUser,
    });

    expect(patch).not.toHaveBeenCalled();
    expect(refreshUser).not.toHaveBeenCalled();
  });
});
