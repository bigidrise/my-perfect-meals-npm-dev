/** Specialized-coach infrastructure with synthetic adapters. No coach is registered by the app. */
import express from "express";
import request from "supertest";
import { PgDialect } from "drizzle-orm/pg-core";

const mockCreate = jest.fn();
jest.mock("openai", () => ({ __esModule: true, default: jest.fn(() => ({ chat: { completions: { create: mockCreate } } })) }));
jest.mock("../db", () => ({ db: { execute: jest.fn(), select: jest.fn() } }));
jest.mock("../services/coaching/adapters", () => ({ getAdapter: jest.fn() }));
jest.mock("../services/coaching/conversationSummarizer", () => ({ loadBoundedHistory: jest.fn() }));
jest.mock("../services/coaching/activityEvents", () => ({ emitActivityEvent: jest.fn() }));
jest.mock("../services/pediatric/authoritativeChildAccess", () => ({ loadOwnedActiveChildProfile: jest.fn() }));
jest.mock("../routes/coachingNavigation", () => ({ __esModule: true, default: require("express").Router() }));
jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, _res: any, next: any) => { req.authUser = { id: "parent" }; next(); },
}));

import { db } from "../db";
import { engine, StructuredCoachingEngine } from "../services/coaching/engine";
import { getAdapter } from "../services/coaching/adapters";
import { loadBoundedHistory } from "../services/coaching/conversationSummarizer";
import { loadOwnedActiveChildProfile } from "../services/pediatric/authoritativeChildAccess";
import { loadChildNutritionContext, resolveOwnedChildSubject } from "../services/coaching/childSubject";
import { memoryScope } from "../services/coaching/subjectScope";
import router from "../routes/coachingEngine";

const children: Record<string, any> = {
  "child-a": { id: "child-a", user_id: "parent", name: "NameA", age_stage: "toddler", allergies: ["peanut"], medical_conditions: ["celiac"] },
  "child-b": { id: "child-b", user_id: "parent", name: "NameB", age_stage: "school_age", allergies: ["egg"], medical_conditions: [] },
};
let conversations: any[] = [];
let messages: any[] = [];
let writes: string[] = [];
const dialect = new PgDialect();

const profile = {
  instructions: "SYNTHETIC COACH",
  screenReply: (reply: string) => reply.includes("UNSAFE")
    ? { allowed: false as const, replacement: "Fixed safe guidance." } : { allowed: true as const },
};
const childAdapter = {
  scopedConversation: profile, safetyRules: [], availableTools: [],
  loadSubject: resolveOwnedChildSubject, loadAdditionalContext: loadChildNutritionContext,
};

beforeEach(() => {
  process.env.NODE_ENV = "development";
  conversations = []; messages = []; writes = [];
  (db.execute as jest.Mock).mockImplementation(async (query: any) => {
    const { sql, params } = dialect.sqlToQuery(query);
    writes.push(sql);
    if (sql.includes("SELECT id FROM coach_conversations") && sql.includes("WHERE id =")) {
      const [id, owner, spec, type, subject] = params;
      return { rows: conversations.filter(c => c.id === id && c.owner === owner && c.spec === spec && c.type === type && c.subject === subject) };
    }
    if (sql.includes("SELECT id FROM coach_conversations")) {
      const [owner, spec, type, subject] = params;
      return { rows: conversations.filter(c => c.owner === owner && c.spec === spec && c.type === type && c.subject === subject) };
    }
    if (sql.includes("INSERT INTO coach_conversations")) {
      const [owner, spec, type, subject] = params as string[];
      const row = { id: `conversation-${conversations.length + 1}`, owner, spec, type, subject };
      conversations.push(row);
      return { rows: [row] };
    }
    if (sql.includes("INSERT INTO coach_messages")) messages.push({ conversation: params[0], content: String(params[1] === "user" ? params[2] : params[1]) });
    return { rows: [{ id: `row-${writes.length}` }] };
  });
  (loadBoundedHistory as jest.Mock).mockImplementation(async (id: string) => ({
    recentMessages: messages.filter(m => m.conversation === id).map(m => ({ role: "user", content: m.content })), rollingContext: null,
  }));
  (loadOwnedActiveChildProfile as jest.Mock).mockImplementation(async (owner: string, id: string) =>
    children[id]?.user_id === owner ? children[id] : null);
  (getAdapter as jest.Mock).mockReturnValue(childAdapter);
  mockCreate.mockReset().mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ message: "General guidance." }) } }] });
});

const ask = (childProfileId: string, message = "What foods help?", conversationId = "", specialization: any = "pediatric") =>
  engine.run({ specialization, subject: { subjectType: "child", subjectId: "ignored", ownerId: "ignored" }, userMessage: message, conversationId },
    { authUser: { id: "parent" }, body: { childProfileId } } as any);
const lastPrompt = () => mockCreate.mock.calls.at(-1)![0].messages[1].content as string;

test("each child gets a separate conversation, history and clinical context", async () => {
  const a = await ask("child-a", "Question about the first child");
  const b = await ask("child-b", "Question about the second child");
  expect(a.conversationId).not.toBe(b.conversationId);
  expect(lastPrompt()).toContain("egg");
  for (const other of ["peanut", "celiac", "first child", "NameA", "NameB"]) expect(lastPrompt()).not.toContain(other);
});

test("another child's conversation id cannot be opened", async () => {
  const a = await ask("child-a", "Private to the first child");
  const b = await ask("child-b", "Hello", a.conversationId);
  expect(b.conversationId).not.toBe(a.conversationId);
  expect(lastPrompt()).not.toContain("Private to the first child");
});

test("memory and summary partitions differ per child and leave the member's unchanged", () => {
  expect(memoryScope("corner", { subjectType: "user", subjectId: "parent", ownerId: "parent" })).toBe("corner");
  expect(memoryScope("pediatric", { subjectType: "child", subjectId: "child-a", ownerId: "parent" })).toBe("pediatric:child:child-a");
});

test("child authority refuses missing, foreign and non-child subjects", async () => {
  await expect(resolveOwnedChildSubject({ authUser: { id: "parent" }, body: {} })).rejects.toMatchObject({ status: 400 });
  await expect(resolveOwnedChildSubject({ authUser: { id: "stranger" }, body: { childProfileId: "child-a" } })).rejects.toMatchObject({ status: 403 });
  await expect(loadChildNutritionContext({ subjectType: "child", subjectId: "child-a", ownerId: "stranger" })).rejects.toMatchObject({ status: 403 });
  await expect(loadChildNutritionContext({ subjectType: "user", subjectId: "parent", ownerId: "parent" })).rejects.toMatchObject({ status: 403 });
});

test("a coach without a scoped profile is unavailable, with no legacy fallback", async () => {
  const legacy = jest.spyOn(StructuredCoachingEngine.prototype, "run");
  (getAdapter as jest.Mock).mockReturnValue({ ...childAdapter, scopedConversation: undefined });
  await expect(ask("child-a")).rejects.toMatchObject({ status: 400 });
  expect(legacy).not.toHaveBeenCalled();
  expect(mockCreate).not.toHaveBeenCalled();
  legacy.mockRestore();
});

test("the older engine refuses specialized coaches", async () => {
  await expect(new StructuredCoachingEngine().run({ specialization: "pregnancy", userMessage: "Hi", conversationId: "",
    subject: { subjectType: "user", subjectId: "parent", ownerId: "parent" } }, {} as any)).rejects.toMatchObject({ status: 400 });
});

test("an unsafe reply is replaced before it is returned or saved", async () => {
  mockCreate.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ message: "UNSAFE dose" }) } }] });
  const result = await ask("child-a");
  expect(result.whatIFound).toBe("Fixed safe guidance.");
  expect(result.meta.specialization).toBe("pediatric");
  expect(JSON.stringify(messages)).not.toContain("UNSAFE");
});

test("a provider failure gives a fixed notice after one call", async () => {
  mockCreate.mockRejectedValue(new Error("synthetic failure"));
  const result = await ask("child-a");
  expect(result.whatIFound).toContain("couldn't answer");
  expect(mockCreate).toHaveBeenCalledTimes(1);
});

test("emergencies skip AI and create no account-level plan for a child", async () => {
  const result = await ask("child-a", "My child has trouble breathing");
  expect(result.meta).toMatchObject({ redFlag: true, specialization: "pediatric" });
  expect(mockCreate).not.toHaveBeenCalled();
  expect(writes.some(sql => sql.includes("coach_action_plans"))).toBe(false);
});

test("member history routes refuse specialized coaches", async () => {
  const app = express(); app.use("/api/coach", router);
  expect((await request(app).get("/api/coach/conversation?specialization=pediatric")).status).toBe(400);
  expect((await request(app).get("/api/coach/bootstrap?specialization=pregnancy")).status).toBe(400);
});

test("the app still registers only the general coach", () => {
  const actual = jest.requireActual("../services/coaching/adapters");
  for (const coach of ["pregnancy", "pediatric"]) expect(() => actual.getAdapter(coach)).toThrow("not yet available");
  expect(actual.getAdapter("corner").scopedConversation).toBeUndefined();
});
