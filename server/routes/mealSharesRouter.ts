import { mealShareRecipeDetailsSchema } from "../../shared/mealShareRecipeDetails";
/**
 * Meal Sharing Routes
 *
 * POST /api/meals/share   — authenticated; creates a shareable meal record,
 *                           auto-attaches Rewardful token for active affiliates.
 * GET  /api/share/:token  — public (no auth); returns safe meal preview data.
 */

import { Router } from "express";
import { resolveMealShareOrigin } from "../services/mealShareOrigin";
import { randomBytes } from "crypto";
import { db } from "../db";
import { mealShares } from "../db/schema/mealShares";
import { userAffiliateAccounts } from "../db/schema/affiliateAccounts";
import { requireAuth, AuthenticatedRequest } from "../middleware/requireAuth";
import { and, eq, isNull } from "drizzle-orm";
import { authorizeAffiliateCommercialAction } from "../services/affiliateAccessAuthorization";
import { z } from "zod";
import { processMealImageForSave } from "../services/imageLifecycle";

const router = Router();

// ─── Generate a short URL-safe token ─────────────────────────────────────────
function makeShareToken(): string {
  return randomBytes(6).toString("base64url").slice(0, 8);
}

// ─── POST /api/meals/share ────────────────────────────────────────────────────
// Meals arrive in many shapes. A value we can't store is dropped, never a
// reason to refuse the link.
const amount = z.preprocess(
  value => typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 10000 ? value : undefined,
  z.number().optional(),
);
const ShareBodySchema = z.object({
  mealName:        z.string().min(1).transform(value => value.slice(0, 200)),
  mealDescription: z.string().transform(value => value.slice(0, 500)).optional(),
  mealImage:       z.string().max(2000).nullish().catch(undefined),
  calories:        amount,
  protein:         amount,
  carbs:           amount,
  fat:             amount,
  recipeDetails: mealShareRecipeDetailsSchema.optional().catch(undefined),
});

router.post("/share", requireAuth, async (req, res) => {
  try {
    const userId = (req as AuthenticatedRequest).authUser.id;
    if (!userId) return res.status(401).json({ error: "Not authenticated" });

    const parsed = ShareBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid share data", details: parsed.error.flatten() });
    }

    const data = parsed.data;
    const origin = resolveMealShareOrigin();

    // Sharing the recipe text remains available without a public URL.
    if (!origin) {
      return res.json({
        shareUrl: null,
        shareToken: null,
      });
    }

    // ── Media lifecycle gate ───────────────────────────────────────────────
    // The Zod schema already rejects base64 (z.string().url() blocks data: URIs).
    // This gate additionally blocks expired DALL-E CDN URLs.
    const TEMP_PATTERNS = ["oaidalleapiprodscus", "blob.core.windows.net", "openai.com"];
    // Stored app images are site-relative; inline data images are not stored.
    let safeMealImage = data.mealImage && /^(https:\/\/|\/(?!\/))/.test(data.mealImage) ? data.mealImage : null;
    if (safeMealImage && TEMP_PATTERNS.some(p => safeMealImage!.includes(p))) {
      try {
        const imgResult = await processMealImageForSave(safeMealImage, data.mealName);
        safeMealImage = imgResult.imageUrl;
      } catch {
        safeMealImage = null;
      }
    }

    // Generate a unique token (retry once on collision — astronomically unlikely)
    let shareToken = makeShareToken();
    const existing = await db.select().from(mealShares).where(eq(mealShares.shareToken, shareToken)).limit(1);
    if (existing.length > 0) shareToken = makeShareToken();

    await db.insert(mealShares).values({
      shareToken,
      userId,
      mealName:        data.mealName,
      mealDescription: data.mealDescription ?? null,
      mealImage:       safeMealImage,
      calories:        data.calories != null ? Math.round(data.calories) : null,
      protein:         data.protein != null ? String(data.protein) : null,
      carbs:           data.carbs   != null ? String(data.carbs)   : null,
      fat:             data.fat     != null ? String(data.fat)     : null,
      recipeDetails:   data.recipeDetails ?? null,
    });

    // Ordinary meal sharing remains available without commercial certification.
    // Attach personal affiliate attribution only after current authorization.
    let referralToken: string | null = null;

    try {
      const accounts = await db
        .select()
        .from(userAffiliateAccounts)
        .where(and(
          eq(userAffiliateAccounts.userId, userId),
          isNull(userAffiliateAccounts.organizationId),
        ))
        .limit(2);

      const account = accounts.length === 1 ? accounts[0] : null;

      if (account?.rewardfulReferralToken && account.rewardfulState === "active") {
        const authz = await authorizeAffiliateCommercialAction({
          scope: "personal",
          userId,
          account,
          action: "view_referral_credentials",
        });

        if (authz.authorized) {
          const [latest] = await db
            .select()
            .from(userAffiliateAccounts)
            .where(and(
              eq(userAffiliateAccounts.id, authz.accountId),
              eq(userAffiliateAccounts.userId, userId),
              isNull(userAffiliateAccounts.organizationId),
              eq(userAffiliateAccounts.rewardfulState, "active"),
              eq(userAffiliateAccounts.rewardfulAffiliateId, authz.rewardfulAffiliateId),
            ))
            .limit(1);

          if (latest?.rewardfulReferralToken === account.rewardfulReferralToken) {
            referralToken = latest.rewardfulReferralToken;
          }
        }
      }
    } catch {
      // Commercial verification failure must not interrupt ordinary meal sharing.
      referralToken = null;
    }

    // Build the public share URL — affiliate token travels as ?via= (Rewardful's standard param)
    const baseUrl = `${origin}/m/${shareToken}`;
    const shareUrl = referralToken
      ? `${baseUrl}?via=${encodeURIComponent(referralToken)}`
      : baseUrl;

    return res.json({ shareUrl, shareToken });
  } catch (err) {
    console.error("[mealShares] POST /share error:", err);
    return res.status(500).json({ error: "Failed to create share link" });
  }
});

// ─── GET /api/share/:token  (PUBLIC — no auth) ────────────────────────────────
router.get("/:token", async (req, res) => {
  try {
    const { token } = req.params;
    if (!token || token.length > 20) return res.status(404).json({ error: "Not found" });

    const [row] = await db
      .select()
      .from(mealShares)
      .where(eq(mealShares.shareToken, token))
      .limit(1);

    if (!row) return res.status(404).json({ error: "Meal not found" });

    const details = mealShareRecipeDetailsSchema.safeParse(row.recipeDetails);

    // Return ONLY the meal data — no userId, no internal identifiers
    return res.json({
      recipeDetails:   details.success ? details.data : null,
      mealName:        row.mealName,
      mealDescription: row.mealDescription ?? null,
      mealImage:       row.mealImage ?? null,
      calories:        row.calories ?? null,
      protein:         row.protein != null ? parseFloat(String(row.protein)) : null,
      carbs:           row.carbs   != null ? parseFloat(String(row.carbs))   : null,
      fat:             row.fat     != null ? parseFloat(String(row.fat))     : null,
    });
  } catch (err) {
    console.error("[mealShares] GET /:token error:", err);
    return res.status(500).json({ error: "Failed to load meal" });
  }
});

export default router;
