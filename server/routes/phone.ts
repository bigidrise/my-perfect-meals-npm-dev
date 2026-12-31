import { Router, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middleware/requireAuth";
import { confirmVerification, PhoneError, phoneState, setSmsConsent, startVerification } from "../services/phoneVerification";

const router = Router();

router.use("/users/:userId", requireAuth, (req, res, next) => {
  const authUserId = (req as AuthenticatedRequest).authUser.id;
  if (req.params.userId !== authUserId) {
    return res.status(403).json({ error: "Forbidden" });
  }
  next();
});

const account = (req: unknown) => (req as AuthenticatedRequest).authUser.id;

export function sendPhoneError(res: Response, error: any) {
  if (error instanceof PhoneError) return res.status(error.status).json({ error: error.message });
  console.error("Phone request failed:", error?.message);
  return res.status(500).json({ error: "Phone request failed" });
}

router.get("/users/:userId/phone", async (req, res) => {
  try { res.json(await phoneState(account(req))); } catch (error) { sendPhoneError(res, error); }
});

router.post("/users/:userId/phone/request-code", async (req, res) => {
  try {
    await startVerification(account(req), req.body?.phone);
    res.json({ ok: true });
  } catch (error) { sendPhoneError(res, error); }
});

router.post("/users/:userId/phone/verify", async (req, res) => {
  try {
    await confirmVerification(account(req), req.body?.code);
    res.json({ ok: true });
  } catch (error) { sendPhoneError(res, error); }
});

router.put("/users/:userId/sms-consent", async (req, res) => {
  try {
    await setSmsConsent(account(req), req.body?.consent);
    res.json({ ok: true });
  } catch (error) { sendPhoneError(res, error); }
});

export default router;
