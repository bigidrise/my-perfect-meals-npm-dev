import { deactivateProCareClient } from "../services/procareActivation";
import { users } from "@shared/schema";
import { clientLinks } from "../db/schema/procare";
import { studios } from "../db/schema/studio";
import type {
  StoredOncologySupportContext,
} from "../../shared/oncologyProfile";

let mockContext: StoredOncologySupportContext | null;
let mockRemainingLinks: any[];
let mockUserExists: boolean;

const mockWrites = jest.fn();
const mockRowLock = jest.fn();
const mockTransaction = jest.fn();

jest.mock("../services/activityLog", () => ({
  logClientActivity: jest.fn(async () => undefined),
}));

jest.mock("../services/legalCheck", () => ({
  checkLegalAcceptance: jest.fn(),
}));

jest.mock("../services/studioBridge", () => ({
  ensureStudioForTrainer: jest.fn(),
}));

jest.mock("../db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: async () => [{
          id: "studio-1",
          name: "Test Studio",
        }],
      }),
    }),
    transaction: async (callback: any) => {
      mockTransaction();

      return callback({
        execute: async () => ({ rows: [] }),
        select: () => ({
          from: (table: any) => ({
            where: () => {
              const name = table?.[Symbol.for("drizzle:Name")];

              if (name === "users") {
                return {
                  for: (mode: string) => {
                    mockRowLock(mode);

                    return {
                      limit: async () => mockUserExists
                        ? [{
                            oncologySupportContext: mockContext,
                          }]
                        : [],
                    };
                  },
                };
              }

              return Promise.resolve(mockRemainingLinks);
            },
          }),
        }),
        update: (table: any) => ({
          set: (values: any) => ({
            where: async () => {
              mockWrites(table, values);
            },
          }),
        }),
      });
    },
  },
}));

const physicianContext: StoredOncologySupportContext = {
  enabled: true,
  symptoms: ["nausea"],
  emphasis: {
    highProteinNutrientDensity: true,
  },
  source: "physician",
  locked: true,
  ownerName: "Test Physician",
  updatedBy: "physician-1",
  updatedAt: "2026-12-01T12:00:00.000Z",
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

async function disconnect(providerId: string) {
  return deactivateProCareClient(
    "patient-1",
    providerId,
    "patient-1",
    "client_self_disconnect",
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockContext = structuredClone(physicianContext);
  mockRemainingLinks = [];
  mockUserExists = true;
});

describe("ProCare oncology disconnection preservation", () => {
  test("locks the customer row before any writes", async () => {
    await disconnect("physician-1");

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockRowLock).toHaveBeenCalledWith("update");

    expect(mockRowLock.mock.invocationCallOrder[0])
      .toBeLessThan(mockWrites.mock.invocationCallOrder[0]);
  });

  test("preserves self-managed oncology after the last provider leaves", async () => {
    mockContext = {
      ...physicianContext,
      source: "self",
      locked: false,
      updatedBy: "patient-1",
      ownerName: null,
    };

    await disconnect("trainer-1");

    expect(userWrites()).toEqual([
      { isProCare: false },
    ]);
  });

  test("retires matching physician authority and preserves history", async () => {
    await disconnect("physician-1");

    expect(userWrites()).toEqual([
      {
        isProCare: false,
        oncologySupportContext: expect.objectContaining({
          enabled: false,
          source: "self",
          locked: false,
          symptoms: ["fatigue_low_prep"],
          ownerName: null,
          patientReported: physicianContext.patientReported,
        }),
      },
    ]);
  });

  test("retires matching physician authority when another link remains", async () => {
    mockRemainingLinks = [{ proUserId: "trainer-1" }];

    await disconnect("physician-1");

    expect(userWrites()).toEqual([
      {
        oncologySupportContext: expect.objectContaining({
          enabled: false,
          locked: false,
          patientReported: physicianContext.patientReported,
        }),
      },
    ]);
  });

  test("preserves another physician's context", async () => {
    mockRemainingLinks = [{ proUserId: "physician-1" }];

    await disconnect("trainer-1");

    expect(userWrites()).toEqual([]);
  });

  test("does not silently delete unverifiable physician ownership", async () => {
    mockContext = {
      ...physicianContext,
      updatedBy: null,
    };

    await disconnect("physician-1");

    expect(userWrites()).toEqual([
      { isProCare: false },
    ]);
  });

  test("handles customers without oncology information", async () => {
    mockContext = null;

    await disconnect("trainer-1");

    expect(userWrites()).toEqual([
      { isProCare: false },
    ]);
  });

  test("rejects missing customer profiles before modifying relationships", async () => {
    mockUserExists = false;

    await expect(disconnect("physician-1"))
      .rejects.toMatchObject({
        code: "CLIENT_NOT_FOUND",
      });

    expect(mockWrites).not.toHaveBeenCalled();
  });

  test.each(["development", "production"])(
    "preserves patient history in %s",
    async runtime => {
      const original = process.env.NODE_ENV;

      try {
        process.env.NODE_ENV = runtime;

        await disconnect("physician-1");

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
