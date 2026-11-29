/**
 * Safety Routes — PIN management + preflight safety check
 *
 * Previously defined as inline app.* handlers inside registerRoutes() in routes.ts.
 * Extracted to a proper router so prod.ts can mount it without duplicating code.
 *
 * Mount with:
 *   app.use("/api", safetyRouter);
 */

import { Router, type Request, type Response, type NextFunction } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { users } from "../../shared/schema";
import { requireAuth, AuthenticatedRequest } from "../middleware/requireAuth";
import {
  hasUserSetPin,
  setUserPin,
  changeUserPin,
  removeUserPin,
  verifyPinAndIssueOverrideToken,
  createAllergyEditToken,
  issueAdvisoryOverrideToken,
} from "../services/safetyPinService";
import { enforceSafetyProfile } from "../services/safetyProfileService";
import { safetyDisplayCopy } from "../utils/safetyDisplayCopy";

const router = Router();

// ── Safety PIN: status ────────────────────────────────────────────────────────
router.get("/safety-pin/status", requireAuth, async (req: any, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const hasPin = await hasUserSetPin(userId);
    res.json({ hasPin });
  } catch (error: any) {
    console.error("Error checking Safety PIN status:", error);
    res.status(500).json({ error: "Failed to check PIN status" });
  }
});

// ── Safety PIN: set (first time) ──────────────────────────────────────────────
router.post("/safety-pin/set", requireAuth, async (req: any, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const { pin } = req.body;

    if (!pin) {
      return res.status(400).json({ error: "PIN is required" });
    }

    const hasPin = await hasUserSetPin(userId);
    if (hasPin) {
      // Allow overwrite during onboarding (network-drop retry case)
      const [userRow] = await db
        .select({ onboardingCompletedAt: users.onboardingCompletedAt })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (userRow?.onboardingCompletedAt) {
        return res.status(400).json({ error: "PIN already set. Use change endpoint." });
      }
    }

    const result = await setUserPin(userId, pin);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }

    res.json({ success: true, message: "Safety PIN set successfully" });
  } catch (error: any) {
    console.error("Error setting Safety PIN:", error);
    res.status(500).json({ error: "Failed to set Safety PIN" });
  }
});

// ── Safety PIN: change ────────────────────────────────────────────────────────
router.post("/safety-pin/change", requireAuth, async (req: any, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const { currentPin, newPin } = req.body;

    if (!currentPin || !newPin) {
      return res.status(400).json({ error: "Current PIN and new PIN are required" });
    }

    const result = await changeUserPin(userId, currentPin, newPin);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }

    res.json({ success: true, message: "Safety PIN changed successfully" });
  } catch (error: any) {
    console.error("Error changing Safety PIN:", error);
    res.status(500).json({ error: "Failed to change Safety PIN" });
  }
});

// ── Safety PIN: remove ────────────────────────────────────────────────────────
router.post("/safety-pin/remove", requireAuth, async (req: any, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const { pin } = req.body;

    if (!pin) {
      return res.status(400).json({ error: "Current PIN is required" });
    }

    const result = await removeUserPin(userId, pin);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }

    res.json({ success: true, message: "Safety PIN removed successfully" });
  } catch (error: any) {
    console.error("Error removing Safety PIN:", error);
    res.status(500).json({ error: "Failed to remove Safety PIN" });
  }
});

// ── Safety PIN: verify + issue one-time override token ────────────────────────
router.post("/safety-pin/verify-override", requireAuth, async (req: any, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const { pin, allergen, mealRequest } = req.body;

    if (!pin) {
      return res.status(400).json({ error: "PIN is required" });
    }
    if (!allergen || !mealRequest) {
      return res.status(400).json({ error: "Allergen and meal request context required" });
    }

    const result = await verifyPinAndIssueOverrideToken(userId, pin, allergen, mealRequest);
    if (!result.success) {
      return res.status(401).json({ error: result.error });
    }

    res.json({
      success: true,
      overrideToken: result.overrideToken,
      message: "Override authorized for this meal only",
    });
  } catch (error: any) {
    console.error("Error verifying Safety PIN:", error);
    res.status(500).json({ error: "Failed to verify PIN" });
  }
});

// ── Safety: verify PIN for allergy editing ────────────────────────────────────
router.post("/safety/verify-pin", requireAuth, async (req: any, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const { pin } = req.body;

    if (!pin) {
      return res.status(400).json({ error: "PIN is required" });
    }

    const result = await createAllergyEditToken(userId, pin);
    if (!result.success) {
      return res.status(401).json({ error: result.error });
    }

    res.json({
      success: true,
      allergyEditToken: result.token,
      message: "Allergy editing authorized for 10 minutes",
    });
  } catch (error: any) {
    console.error("Error verifying Safety PIN for allergy edit:", error);
    res.status(500).json({ error: "Failed to verify PIN" });
  }
});

// ── SafetyGuard preflight check ───────────────────────────────────────────────
// Called by the client BEFORE generation for instant feedback (no progress-bar-then-fail UX).
// Supports authenticated users (DB profile) and guests (request-provided allergies).
// Genuine guests can use this endpoint, but a browser expecting its session
// (or a native client presenting a bearer token) must never be downgraded to
// the allergy-free guest path. requireAuth is the same session-first resolver
// used by protected routes, including security-version and idle-time checks.
function resolvePreflightIdentity(req: Request, res: Response, next: NextFunction) {
  const expectsAuthentication =
    Boolean((req as any).session?.userId) ||
    Boolean(req.headers["x-auth-token"]) ||
    req.headers["x-safety-auth-intent"] === "authenticated";
  if (expectsAuthentication) {
    void requireAuth(req, res, next);
    return;
  }
  next();
}

router.post("/safety-check", resolvePreflightIdentity, async (req: any, res) => {
  try {
    const { input, builderId = "preflight", guestAllergies } = req.body;

    if (!input || typeof input !== "string") {
      return res.status(400).json({ error: "input text is required" });
    }

    const resolvedUserId: string | undefined = req.authUser?.id;

    if (resolvedUserId) {
      const safetyCheck = await enforceSafetyProfile(resolvedUserId, { kind: "food_intent", requestedDish: input }, builderId, {
        safetyMode: "STRICT",
        correlationId: (req as any).id,
      });
      if (process.env.NODE_ENV === "development") {
        console.log("[SafetyCheck] Authenticated preflight", {
          correlationId: (req as any).id,
          subjectUserId: resolvedUserId,
          identitySource: req.session?.userId ? "session" : "bearer",
          builderId,
          result: safetyCheck.result,
        });
      }
      if (safetyCheck.result === "ADVISORY" && safetyCheck.reasonCode) {
        const { emitActivityEvent } = await import("../services/coaching/activityEvents");
        emitActivityEvent({
          ownerUserId: resolvedUserId,
          eventType: "recommendation_conflict_detected",
          eventClass: "usage",
          sourceFeature: builderId === "create-dish" ? "create_a_dish" : "meal_builder",
          entityType: "food_decision",
          entityId: (req as any).id,
          metadata: {
            ruleCategory: safetyCheck.reasonCode.split(":")[0],
            reasonCode: safetyCheck.reasonCode,
            enforcementLevel: safetyCheck.enforcementLevel,
            requestedFood: safetyCheck.requestedFood,
            recommendationOffered: Boolean(safetyCheck.recommendedAlternative),
            correlationId: (req as any).id,
          },
        }).catch(error => console.error("[FoodGovernance] Conflict event failed:", error));
      }
      const display = safetyDisplayCopy(
        safetyCheck,
        req.authUser?.preferredLanguage ?? "auto"
      );

      return res.json({
        result: safetyCheck.result,
        blockedTerms: safetyCheck.blockedTerms,
        blockedCategories: safetyCheck.blockedCategories,
        ambiguousTerms: safetyCheck.ambiguousTerms,
        message: display.message,
        suggestion: display.suggestion,
        diet: safetyCheck.diet,
        allergyConflict: safetyCheck.allergyConflict ?? null,
        reasonCode: safetyCheck.reasonCode,
        enforcementLevel: safetyCheck.enforcementLevel,
        overrideAllowed: safetyCheck.overrideAllowed,
        requestedFood: safetyCheck.requestedFood,
        recommendedAlternative: display.recommendedAlternative,
      });
    }

    // Guest with allergies provided in the request
    if (guestAllergies && Array.isArray(guestAllergies) && guestAllergies.length > 0) {
      const { enforceSafetyProfileSync } = await import("../services/safetyProfileService");
      const guestProfile = {
        userId: "guest",
        allergies: guestAllergies,
        dietaryRestrictions: [],
        healthConditions: [],
        avoidIngredients: [],
      };
      const safetyCheck = enforceSafetyProfileSync(guestProfile, { kind: "food_intent", requestedDish: input });
      const display = safetyDisplayCopy(
        safetyCheck,
        req.authUser?.preferredLanguage ?? "auto"
      );

      return res.json({
        result: safetyCheck.result,
        blockedTerms: safetyCheck.blockedTerms,
        blockedCategories: safetyCheck.blockedCategories,
        ambiguousTerms: safetyCheck.ambiguousTerms,
        message: display.message,
        suggestion: display.suggestion,
        diet: safetyCheck.diet,
        allergyConflict: safetyCheck.allergyConflict ?? null,
      });
    }

    // No auth, no guest allergies — allow
    console.log("[SafetyCheck] Guest request with no allergies - allowing");
    return res.json({
      result: "SAFE",
      blockedTerms: [],
      blockedCategories: [],
      ambiguousTerms: [],
      message: "No safety profile configured",
    });
  } catch (error: any) {
    console.error("Error in safety preflight check:", error);
    res.status(500).json({ error: "Failed to perform safety check" });
  }
});

router.post("/food-governance/acknowledge", requireAuth, async (req: any, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    const { input, builderId = "preflight", reasonCode } = req.body;
    if (!input || typeof input !== "string" || !reasonCode || typeof reasonCode !== "string") {
      return res.status(400).json({ error: "Request text and reason code are required" });
    }
    const assessment = await enforceSafetyProfile(userId, { kind: "food_intent", requestedDish: input }, builderId, {
      safetyMode: "STRICT",
      correlationId: (req as any).id,
    });
    if (
      assessment.result !== "ADVISORY" ||
      assessment.enforcementLevel !== "advisory" ||
      assessment.overrideAllowed !== true ||
      assessment.reasonCode !== reasonCode ||
      !assessment.requestedFood
    ) {
      return res.status(403).json({
        error: "This food-governance rule cannot be bypassed.",
        overrideAllowed: false,
      });
    }
    const governanceOverrideToken = issueAdvisoryOverrideToken(
      userId,
      assessment.reasonCode,
      assessment.requestedFood,
      input,
      builderId,
    );
    return res.json({
      success: true,
      governanceOverrideToken,
      reasonCode: assessment.reasonCode,
      requestedFood: assessment.requestedFood,
      message: `Acknowledged. Chef will include ${assessment.requestedFood} for this request while preserving all other protections.`,
    });
  } catch (error) {
    console.error("[FoodGovernance] Advisory acknowledgement failed:", error);
    return res.status(500).json({ error: "Failed to acknowledge this recommendation" });
  }
});

export default router;
