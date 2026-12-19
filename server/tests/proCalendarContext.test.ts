import express from "express";
import request from "supertest";

const mockAuth = { user: null as { id: string } | null };
const mockRows = jest.fn();

jest.mock("../db", () => ({
  db: {
    select: jest.fn(() => ({
      from: jest.fn(() => ({
        where: jest.fn(() => ({
          limit: jest.fn(() => mockRows()),
        })),
        innerJoin: jest.fn(() => ({
          where: jest.fn(() => ({
            limit: jest.fn(() => mockRows()),
          })),
        })),
      })),
    })),
  },
}));

jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    if (!mockAuth.user) {
      return res.status(401).json({ error: "Authentication required" });
    }
    req.authUser = mockAuth.user;
    next();
  },
}));

jest.mock("../data/weekBoardsRepo", () => ({
  getWeekBoard: jest.fn(),
  upsertWeekBoard: jest.fn(),
}));

jest.mock("../services/imageLifecycle", () => ({
  processMealImageForSave: jest.fn(),
}));

jest.mock("../services/activityLog", () => ({
  logActivityFireAndForget: jest.fn(),
}));

jest.mock("../services/pushNotify", () => ({
  pushToUser: jest.fn(),
}));

import router from "../routes/proWeekBoard";
import { todayInTimezone } from "../services/nutritionDayService";
import { getWeekBoard, upsertWeekBoard } from "../data/weekBoardsRepo";

const app = express();
app.use("/api/pro", router);

const endpoint = "/api/pro/clients/test-client/calendar-context";

beforeEach(() => {
  jest.clearAllMocks();
  mockRows.mockReset();
  mockAuth.user = { id: "test-professional" };
});

describe("Authorized international calendar context", () => {
  test("unauthenticated requests are denied before database access", async () => {
    mockAuth.user = null;

    const res = await request(app).get(endpoint);

    expect(res.status).toBe(401);
    expect(mockRows).not.toHaveBeenCalled();
  });

  test("professional without an active relationship is denied", async () => {
    mockRows.mockResolvedValue([]);

    const res = await request(app).get(endpoint);

    expect(res.status).toBe(403);
    expect(mockRows).toHaveBeenCalledTimes(3);
  });

  test("active care team receives the client's Indian timezone", async () => {
    mockRows
      .mockResolvedValueOnce([{
        role: "trainer",
        permissions: { canViewMacros: true },
        clientCanEdit: true,
      }])
      .mockResolvedValueOnce([{ timezone: "Asia/Kolkata" }]);

    const res = await request(app).get(endpoint);

    expect(res.status).toBe(200);
    expect(res.body.timezone).toBe("Asia/Kolkata");
    expect(res.body.todayISO).toBe(todayInTimezone("Asia/Kolkata"));
    expect(res.body.todayISO).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(res.body.weekStartISO).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(getWeekBoard).not.toHaveBeenCalled();
    expect(upsertWeekBoard).not.toHaveBeenCalled();
  });

  test("active professional link receives client timezone", async () => {
    mockRows
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ active: true }])
      .mockResolvedValueOnce([{ timezone: "Pacific/Auckland" }]);

    const res = await request(app).get(endpoint);

    expect(res.status).toBe(200);
    expect(res.body.timezone).toBe("Pacific/Auckland");
  });

  test("unrelated studio owner is denied", async () => {
    mockRows
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ownerUserId: "other-owner" }]);

    const res = await request(app).get(endpoint);

    expect(res.status).toBe(403);
  });

  test("timezone database failure does not silently return UTC", async () => {
    mockRows
      .mockResolvedValueOnce([{
        role: "trainer",
        permissions: {},
        clientCanEdit: true,
      }])
      .mockRejectedValueOnce(new Error("Synthetic database failure"));

    const res = await request(app).get(endpoint);

    expect(res.status).toBe(500);
    expect(res.body.timezone).toBeUndefined();
  });

  test("missing saved timezone safely resolves to UTC", async () => {
    mockRows
      .mockResolvedValueOnce([{
        role: "trainer",
        permissions: {},
        clientCanEdit: true,
      }])
      .mockResolvedValueOnce([{ timezone: null }]);

    const res = await request(app).get(endpoint);

    expect(res.status).toBe(200);
    expect(res.body.timezone).toBe("UTC");
  });
});
