import express from "express";
import request from "supertest";

const create = jest.fn();
const dbCall = jest.fn(() => { throw new Error("database must not be touched"); });
jest.mock("openai", () => jest.fn(() => ({ chat: { completions: { create } } })));
jest.mock("../services/imageLifecycle", () => ({ processMealImageForSave: jest.fn() }));
jest.mock("../services/pediatric/readOnlyImageRecovery", () => ({ recoverOriginalPediatricImage: jest.fn() }));
jest.mock("../db", () => ({ db: { execute: dbCall, select: dbCall, insert: dbCall, update: dbCall, delete: dbCall } }));
jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    if (!req.headers["x-test-user"]) return res.status(401).json({ error: "Unauthorized" });
    req.authUser = { id: "synthetic-user", preferredLanguage: req.headers["x-test-lang"] ?? "en" };
    next();
  },
}));

import router from "../routes/myPerfectBeginning";

const app = express();
app.use(express.json());
app.use("/api/my-perfect-beginning", router);
const post = () => request(app).post("/api/my-perfect-beginning/parents-corner");
const body = { message: "My baby has a fever", childContext: { id: "child" } };

describe("Parent's Corner coaching pause", () => {
  it("still requires sign-in", async () => {
    expect((await post().send(body)).status).toBe(401);
  });

  it.each([
    ["en", "paused"],
    ["es", "en pausa"],
  ])("answers in %s without touching profiles or AI", async (lang, phrase) => {
    const res = await post().set("x-test-user", "1").set("x-test-lang", lang).send(body);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("parents_corner_paused");
    expect(res.body.error).toContain(phrase);
    expect(dbCall).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});
