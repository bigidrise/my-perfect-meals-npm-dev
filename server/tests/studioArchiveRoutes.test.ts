import express from "express";
import request from "supertest";

jest.mock("nanoid", () => ({ nanoid: () => "test-id" }));
jest.mock("../services/activityLog", () => ({}));
jest.mock("../services/emailService", () => ({}));
jest.mock("../services/pushNotify", () => ({}));
jest.mock("../services/builderAssignment", () => ({ VALID_BUILDERS: [] }));
jest.mock("../services/manualStudioProvisioning", () => ({}));
jest.mock("../services/procareStudioReadiness", () => ({}));
jest.mock("../services/emailIdentityService", () => ({}));
jest.mock("../lib/auditLog", () => ({}));
jest.mock("../middleware/requireAuth", () => ({}));
jest.mock("uuid", () => ({ v4: () => "test-id" }));
const mockDeactivate = jest.fn();
const mockRows: any[][] = [];
jest.mock("../db", () => ({ db: { select: () => ({ from: () => ({ where: async () => mockRows.shift() ?? [] }) }) } }));
jest.mock("../services/procareActivation", () => ({ deactivateProCareClient: (...a: any[]) => mockDeactivate(...a) }));
jest.mock("../services/engagementHistory", () => ({
  lastEngagementEnd: jest.fn(async () => null), listArchivedEngagements: jest.fn(async () => []),
}));
jest.mock("../services/careInvitationAcceptance", () => ({}));
jest.mock("../lib/orgIsolation", () => ({ assertSameOrg: jest.fn(async () => undefined), handleOrgIsolationError: () => false }));

import router from "../routes/studioRoutes";

const app = express().use(express.json(), (req: any, _res, next) => { req.authUser = { id: "pro" }; next(); }, router);
beforeEach(() => { mockRows.length = 0; mockDeactivate.mockReset(); });

test("manual restoration is refused without touching the database", async () => {
  const res = await request(app).patch("/s1/clients/c1/restore");
  expect(res.status).toBe(410);
  expect(res.body.code).toBe("FRESH_INVITATION_REQUIRED");
  expect(mockDeactivate).not.toHaveBeenCalled();
});

test("archive reports success only when disconnection succeeds", async () => {
  mockRows.push([{ id: "s1" }], [{ id: "m1" }]);
  mockDeactivate.mockRejectedValueOnce(new Error("database unavailable"));
  expect((await request(app).patch("/s1/clients/c1/archive")).status).toBe(500);
  mockRows.push([{ id: "s1" }], [{ id: "m1" }]);
  expect((await request(app).patch("/s1/clients/c1/archive")).body).toEqual({ success: true });
  expect(mockDeactivate).toHaveBeenLastCalledWith("c1", "pro", "pro", "provider_archive");
});

test("another provider's Studio and unknown clients are denied", async () => {
  mockRows.push([]);
  expect((await request(app).patch("/s1/clients/c1/archive")).status).toBe(404);
  mockRows.push([]);
  expect((await request(app).get("/s1/clients/archived")).status).toBe(404);
  mockRows.push([{ id: "s1" }], []);
  expect((await request(app).patch("/s1/clients/stranger/archive")).status).toBe(404);
  expect(mockDeactivate).not.toHaveBeenCalled();
});
