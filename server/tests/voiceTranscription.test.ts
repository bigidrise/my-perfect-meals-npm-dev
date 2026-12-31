/** Access and cost limits for paid transcription. OpenAI and sign-in are mocked. */
import express from "express";
import type { Server } from "node:http";

const mockCreate = jest.fn(async () => ({ text: "two eggs" }));
jest.mock("openai", () => ({ __esModule: true, default: class { audio = { transcriptions: { create: mockCreate } }; } }));
jest.mock("../middleware/requireAuth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    const token = req.get("x-auth-token");
    if (!token?.startsWith("valid-")) return res.status(401).json({ error: "Authentication required" });
    req.authUser = { id: token.slice(6) };
    next();
  },
}));

import { createVoiceTranscription, VOICE_LIMITS } from "../routes/voiceTranscription";

let server: Server;
let url: string;
const previousKey = process.env.OPENAI_API_KEY;

beforeEach(() => {
  mockCreate.mockClear();
  process.env.OPENAI_API_KEY = "synthetic";
  const app = express();
  app.set("trust proxy", 1);
  app.post("/api/voice/transcribe", ...createVoiceTranscription());
  server = app.listen(0);
  url = `http://127.0.0.1:${(server.address() as any).port}/api/voice/transcribe`;
});
afterEach(() => { server.close(); });
afterAll(() => { process.env.OPENAI_API_KEY = previousKey; });

function send({ token, ip = "203.0.113.1", bytes = 1000, fields = {} }: { token?: string; ip?: string; bytes?: number; fields?: Record<string, string> } = {}) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append("audio", new Blob([new Uint8Array(bytes)]), "voice.webm");
  return fetch(url, { method: "POST", body: form, headers: { "x-forwarded-for": ip, ...(token ? { "x-auth-token": token } : {}) } });
}

it("transcribes for a signed-in member and for a guest", async () => {
  expect(await (await send({ token: "valid-a" })).json()).toEqual({ transcript: "two eggs" });
  expect((await send()).status).toBe(200);
});

it("rejects an invalid or expired credential without calling OpenAI", async () => {
  expect((await send({ token: "expired" })).status).toBe(401);
  expect(mockCreate).not.toHaveBeenCalled();
});

it("limits a guest address, whatever account it claims", async () => {
  for (let i = 0; i < VOICE_LIMITS.guest.perHour; i++) expect((await send()).status).toBe(200);
  expect((await send({ fields: { userId: "a" } })).status).toBe(429);
  expect(mockCreate).toHaveBeenCalledTimes(VOICE_LIMITS.guest.perHour);
  expect((await send({ token: "valid-a" })).status).toBe(200);
});

it("limits a member by account across addresses", async () => {
  for (let i = 0; i < VOICE_LIMITS.member.perTenMinutes; i++) await send({ token: "valid-a", ip: `198.51.100.${i}` });
  expect((await send({ token: "valid-a", ip: "198.51.100.200" })).status).toBe(429);
  expect((await send({ token: "valid-b" })).status).toBe(200);
});

it("caps all guests together even when addresses change", async () => {
  const original = VOICE_LIMITS.guest.allGuestsPerDay;
  VOICE_LIMITS.guest.allGuestsPerDay = 3;
  server.close();
  const app = express();
  app.set("trust proxy", 1);
  app.post("/api/voice/transcribe", ...createVoiceTranscription());
  server = app.listen(0);
  url = `http://127.0.0.1:${(server.address() as any).port}/api/voice/transcribe`;
  VOICE_LIMITS.guest.allGuestsPerDay = original;
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push((await send({ ip: `192.0.2.${i}` })).status);
  expect(statuses).toEqual([200, 200, 200, 429]);
});

it("refuses oversized recordings before calling OpenAI", async () => {
  expect((await send({ bytes: VOICE_LIMITS.guest.bytes + 1 })).status).toBe(413);
  expect(mockCreate).not.toHaveBeenCalled();
  expect((await send({ token: "valid-a", bytes: VOICE_LIMITS.guest.bytes + 1 })).status).toBe(200);
});
