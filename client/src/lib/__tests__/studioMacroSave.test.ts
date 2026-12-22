/** @jest-environment jsdom */

import { apiRequest } from "@/lib/apiRequest";
import {
  getMacroTargets,
  notifyStudioMacroTargetsChanged,
  saveStudioMacroTargets,
} from "../dailyLimits";

jest.mock("@/lib/apiRequest", () => ({
  apiRequest: jest.fn(),
}));

const request = jest.mocked(apiRequest);

const macros = {
  protein: 133,
  starchyCarbs: 116,
  fibrousCarbs: 78,
  fat: 60,
};

describe("authoritative Studio macro saving", () => {
  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    request.mockResolvedValue({ ok: true } as never);
  });

  it("sends exactly one request with the complete carbohydrate allocation", async () => {
    await saveStudioMacroTargets("client-a", macros);

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      "/api/users/client-a/macro-targets",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          calories: 1848,
          protein_g: 133,
          carbs_g: 194,
          fat_g: 60,
          starchyCarbs_g: 116,
          fibrousCarbs_g: 78,
        }),
      }),
    );

    expect(getMacroTargets("client-a")).toMatchObject({
      starchyCarbs_g: 116,
      fibrousCarbs_g: 78,
    });

    expect(getMacroTargets("client-b")).toBeNull();
  });

  it("does not cache rejected targets", async () => {
    request.mockRejectedValueOnce(new Error("Access denied"));

    await expect(
      saveStudioMacroTargets("client-a", macros),
    ).rejects.toThrow("Access denied");

    expect(getMacroTargets("client-a")).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("preserves the last confirmed targets if a replacement fails", async () => {
    await saveStudioMacroTargets("client-a", macros);
    request.mockRejectedValueOnce(new Error("Save failed"));

    await expect(
      saveStudioMacroTargets("client-a", { ...macros, protein: 150 }),
    ).rejects.toThrow("Save failed");

    expect(getMacroTargets("client-a")?.protein_g).toBe(133);
  });

  it("rejects missing carbohydrate allocations before sending a request", async () => {
    await expect(saveStudioMacroTargets("client-a", {
      protein: 133,
      starchyCarbs: 116,
      fat: 60,
    })).rejects.toThrow("Invalid Studio macro targets");

    expect(request).not.toHaveBeenCalled();
  });

  it("refreshes both existing macro update event consumers", () => {
    const targetsUpdated = jest.fn();
    const macrosUpdated = jest.fn();

    window.addEventListener("mpm:targetsUpdated", targetsUpdated);
    window.addEventListener("macros:updated", macrosUpdated);

    try {
      notifyStudioMacroTargetsChanged();
      expect(targetsUpdated).toHaveBeenCalledTimes(1);
      expect(macrosUpdated).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("mpm:targetsUpdated", targetsUpdated);
      window.removeEventListener("macros:updated", macrosUpdated);
    }
  });
});
