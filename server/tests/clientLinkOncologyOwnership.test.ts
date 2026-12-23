import { endLink } from "../services/clientLinkService";
import { users } from "@shared/schema";
import type { StoredOncologySupportContext } from "../../shared/oncologyProfile";

let mockContext: StoredOncologySupportContext | null;
let mockActiveLink: boolean;
let mockClientExists: boolean;

const mockWrites = jest.fn();
const mockLock = jest.fn();

jest.mock("../db", () => ({
  db: {
    transaction: async (callback: any) => callback({
      select: () => ({
        from: () => ({
          where: () => ({
            for: (mode: string) => {
              mockLock(mode);
              return {
                limit: async () => mockClientExists
                  ? [{ oncologySupportContext: mockContext }]
                  : [],
              };
            },
          }),
        }),
      }),
      update: (table: any) => ({
        set: (values: any) => ({
          where: () => {
            mockWrites(table, values);
            return {
              returning: async () => mockActiveLink
                ? [{ id: "link-1" }]
                : [],
            };
          },
        }),
      }),
    }),
  },
}));

const physicianContext: StoredOncologySupportContext = {
  enabled: true,
  symptoms: ["nausea"],
  emphasis: { highProteinNutrientDensity: true },
  source: "physician",
  locked: true,
  ownerName: "Test Physician",
  updatedBy: "physician-1",
  updatedAt: "2026-12-06T00:00:00.000Z",
  profileVersion: 2,
  patientReported: {
    cancerLocations: ["breast"],
    diseaseStatus: "remission",
    treatmentStatus: "ongoing",
    treatmentModalities: ["hormone_therapy"],
    reportedSymptoms: ["fatigue_low_prep"],
  },
};

function userWrites() {
  return mockWrites.mock.calls
    .filter(([table]) => table === users)
    .map(([, values]) => values);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockContext = structuredClone(physicianContext);
  mockActiveLink = true;
  mockClientExists = true;
});

describe("Alternate relationship termination oncology ownership", () => {
  test("locks the customer before modifying the relationship", async () => {
    await endLink("patient-1", "physician-1");

    expect(mockLock).toHaveBeenCalledWith("update");
    expect(mockLock.mock.invocationCallOrder[0])
      .toBeLessThan(mockWrites.mock.invocationCallOrder[0]);
  });

  test("retires matching physician authority and preserves history", async () => {
    await endLink("patient-1", "physician-1");

    expect(userWrites()).toHaveLength(1);
    expect(userWrites()[0].oncologySupportContext).toMatchObject({
      enabled: false,
      locked: false,
      source: "self",
      patientReported: physicianContext.patientReported,
    });
  });

  test("preserves another physician's context", async () => {
    await endLink("patient-1", "physician-2");
    expect(userWrites()).toEqual([]);
  });

  test("preserves self-managed oncology support", async () => {
    mockContext = {
      ...physicianContext,
      source: "self",
      locked: false,
      updatedBy: "patient-1",
    };

    await endLink("patient-1", "trainer-1");
    expect(userWrites()).toEqual([]);
  });

  test("preserves unattributed physician ownership for review", async () => {
    mockContext = {
      ...physicianContext,
      updatedBy: null,
    };

    await endLink("patient-1", "physician-1");
    expect(userWrites()).toEqual([]);
  });

  test("does not create an oncology record when none exists", async () => {
    mockContext = null;

    await endLink("patient-1", "physician-1");
    expect(userWrites()).toEqual([]);
  });

  test("does not retire authority when no active link was ended", async () => {
    mockActiveLink = false;

    await endLink("patient-1", "physician-1");
    expect(userWrites()).toEqual([]);
  });

  test("rejects missing customer profiles before writing", async () => {
    mockClientExists = false;

    await expect(endLink("patient-1", "physician-1"))
      .rejects.toMatchObject({ code: "CLIENT_NOT_FOUND" });

    expect(mockWrites).not.toHaveBeenCalled();
  });

  test.each(["development", "production"])(
    "preserves patient history in %s",
    async runtime => {
      const original = process.env.NODE_ENV;

      try {
        process.env.NODE_ENV = runtime;

        await endLink("patient-1", "physician-1");

        expect(userWrites()[0].oncologySupportContext)
          .toMatchObject({
            enabled: false,
            patientReported: physicianContext.patientReported,
          });
      } finally {
        if (original === undefined) {
          delete process.env.NODE_ENV;
        } else {
          process.env.NODE_ENV = original;
        }
      }
    },
  );
});
