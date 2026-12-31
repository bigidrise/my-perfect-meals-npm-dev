/**
 * Speech-to-text for dictation. Each call is billed by OpenAI, so nobody gets
 * unlimited use.
 *
 * Members: signed in, limited per account.
 * Guests: the guest builder offers dictation and guests have no server
 * identity, so they get a small per-address allowance, a smaller recording size
 * and a shared daily ceiling.
 *
 * Counters are in memory, so limits apply per server instance.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import multer from "multer";
import OpenAI from "openai";
import { requireAuth, type AuthenticatedRequest } from "../middleware/requireAuth";

export const VOICE_LIMITS = {
  member: { perTenMinutes: 20, perDay: 100, bytes: 10 * 1024 * 1024 },
  // A 60 second recording is about 1 MB.
  guest: { perHour: 5, allGuestsPerDay: 200, bytes: 1.5 * 1024 * 1024 },
};

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const member = (req: Request) => (req as Partial<AuthenticatedRequest>).authUser?.id;

/** Any presented credential must be valid; with none, the caller is a guest. */
const identify: RequestHandler = (req, res, next) => {
  const signedIn = Boolean((req as any).session?.userId || req.get("x-auth-token"));
  return signedIn ? requireAuth(req, res, next) : next();
};

function limiter(windowMs: number, limit: number, key: (req: Request) => string, applies: (req: Request) => boolean) {
  return rateLimit({
    windowMs,
    limit,
    keyGenerator: key,
    skip: req => !applies(req),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many voice requests. Please type instead or try again later.", code: "VOICE_LIMIT_REACHED" },
  });
}

function receiveAudio(req: Request, res: Response, next: NextFunction) {
  const { bytes } = member(req) ? VOICE_LIMITS.member : VOICE_LIMITS.guest;
  multer({ storage: multer.memoryStorage(), limits: { fileSize: bytes, files: 1, fields: 5 } })
    .single("audio")(req, res, (error: unknown) => {
      if (!error) return next();
      const tooLarge = (error as { code?: string }).code === "LIMIT_FILE_SIZE";
      res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? "Recording is too large" : "Invalid audio upload" });
    });
}

const transcribe: RequestHandler = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No audio file provided" });
    }
    if (!process.env.OPENAI_API_KEY) {
      return res.status(503).json({ error: "OpenAI API key not configured" });
    }
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const audioFile = new File([req.file.buffer as unknown as BlobPart], "audio.wav", { type: "audio/wav" });
    const transcription = await openai.audio.transcriptions.create({ file: audioFile, model: "whisper-1" });
    res.json({ transcript: transcription.text });
  } catch (error: any) {
    console.error("Transcription error:", error?.message);
    res.status(500).json({ error: "Failed to transcribe audio" });
  }
};

/** A factory so each app instance (and test) has its own counters. */
export function createVoiceTranscription(): RequestHandler[] {
  const isMember = (req: Request) => Boolean(member(req));
  const isGuest = (req: Request) => !member(req);
  const account = (req: Request) => `user:${member(req)}`;
  const address = (req: Request) => ipKeyGenerator(req.ip ?? "unknown");
  return [
    identify,
    limiter(10 * MINUTE, VOICE_LIMITS.member.perTenMinutes, account, isMember),
    limiter(DAY, VOICE_LIMITS.member.perDay, account, isMember),
    limiter(60 * MINUTE, VOICE_LIMITS.guest.perHour, address, isGuest),
    limiter(DAY, VOICE_LIMITS.guest.allGuestsPerDay, () => "all-guests", isGuest),
    receiveAudio,
    transcribe,
  ];
}
