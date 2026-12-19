import { Router } from "express";
import { WineListHelperRequest, PairingItem } from "@shared/types/pairings";
import { enforceSafetyProfile } from "../services/safetyProfileService";
import { loadPairingsProfile } from "../services/pairings/profileContext";
import { buildPairingsConstraints } from "../services/pairings/pairingsPersonalization";
import { generatePairingImages } from "../services/pairings/pairingsImageService";
import { chatJson } from "../utils/openaiSafe";
import { log } from "../vite";
import { loadGenerationProtocolEnvelope, ProtocolContextUnavailableError, enforceBeforeGenerate, buildGuestEnvelope } from "../services/protocolEnvelope";
import {
  developmentPairingFoundationEnabled, resolveDevelopmentPairingContext,
  validateDevelopmentWineList, PairingFoundationError, COMPOSITION_NOTE,
} from "../services/pairings/developmentPairingFoundation";
import { parseWineListEntries, wineListIdentityInstructions } from "../services/pairings/wineListIdentity";

const router = Router();

function buildWineListPrompt(wineListText: string, mealContext: string | undefined, constraints: string): string {
  const mealLine = mealContext
    ? `The user is planning to eat: "${mealContext}". Recommend the best wine from the list for this meal.`
    : "No specific meal mentioned. Provide general pairing suggestions for each wine.";

  return `You are a world-class sommelier and wine educator.

MULTILINGUAL SUPPORT: The user may submit requests in any language. Interpret the intent regardless of language and generate results in the same language as the input unless the user asks otherwise.

The user has pasted a wine list from a restaurant and needs help understanding it.

WINE LIST:
${wineListText}

${mealLine}

For EACH wine on the list, provide:
- category: "wine" (always)
- name: the wine name exactly as listed
- explanation: Explain what this wine is in simple, approachable language. Describe the grape variety, region style, and what to expect when drinking it. Explain the flavor science — how acidity, tannins, body, and fruit character define this wine. Do NOT use generic descriptions.
- alternatives: 2-3 similar wines the user might also enjoy
- servingTips: ideal food pairings, serving temperature, decanting notes
- flavorProfile: array of 3-6 tasting notes (REQUIRED)
- body: "light", "medium", or "full" (REQUIRED)
- acidity: "low", "medium", or "high" (REQUIRED)
- sweetness: "dry", "off-dry", or "sweet" (REQUIRED)
${constraints}

Also determine which wine is the BEST CHOICE overall${mealContext ? " for the specified meal" : ""} and explain why.

Return valid JSON:
{
  "bestChoice": {
    "name": "...",
    "explanation": "Why this is the best choice..."
  },
  "pairings": [
    {
      "category": "wine",
      "name": "...",
      "explanation": "...",
      "alternatives": ["...", "..."],
      "servingTips": "...",
      "flavorProfile": ["...", "..."],
      "body": "light|medium|full",
      "acidity": "low|medium|high",
      "sweetness": "dry|off-dry|sweet"
    }
  ]
}`;
}

router.post("/", async (req, res) => {
  try {
    const authUser = (req as any).authUser;
    if (!authUser?.id) {
      return res.status(401).json({ error: "Authentication required" });
    }
    const userId = authUser.id;

    const parsed = WineListHelperRequest.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid request", details: parsed.error.flatten() });
    }

    const { wineListText, mealContext, safetyMode, overrideToken } = parsed.data;

    const safetyInput = [wineListText, mealContext].filter(Boolean).join(" ");
    const safetyCheck = await enforceSafetyProfile(userId, safetyInput, "wine-list-helper", {
      safetyMode: safetyMode || "STRICT",
      overrideToken,
      correlationId: (req as any).id,
    });

    if (safetyCheck.result === "BLOCKED" || safetyCheck.result === "AMBIGUOUS") {
      return res.status(400).json({
        error: "Safety check failed",
        safety: safetyCheck,
      });
    }

    const foundationContext = developmentPairingFoundationEnabled()
      ? await resolveDevelopmentPairingContext(userId, "wine_list_helper") : null;
    const entries = foundationContext ? parseWineListEntries(wineListText) : [];
    const constraints = foundationContext
      ? { fullConstraintBlock: foundationContext.constraints }
      : buildPairingsConstraints(await loadPairingsProfile(userId));

    // ── Protocol envelope: add identity-level enforcement above profile constraints ──
    const wineListEnvelope = foundationContext?.envelope ?? await loadGenerationProtocolEnvelope(userId);
    const wineListProtocolBlock = foundationContext
      ? "" : enforceBeforeGenerate(wineListEnvelope, { generatorName: 'wine_list_helper' }).combined;
    const augmentedConstraints = wineListProtocolBlock
      ? `${wineListProtocolBlock}\n${constraints.fullConstraintBlock}`
      : constraints.fullConstraintBlock;

    const prompt = buildWineListPrompt(wineListText, mealContext, foundationContext
      ? `${augmentedConstraints}\n${wineListIdentityInstructions(entries)}\nIf there are no other eligible listed wines, return an empty alternatives array.`
      : augmentedConstraints);

    let aiResult: any;
    try {
      aiResult = await chatJson({
        workload: "mealGeneration",
        system: "You are a premium wine education AI. Return only valid JSON.",
        user: prompt,
        temperature: 0.6,
      });
    } catch (err: any) {
      log(`[WineListHelper] OpenAI call failed: ${err.message}`, "error");
      return res.status(500).json({ error: "AI generation failed" });
    }

    const bestChoice = aiResult?.bestChoice;
    const pairings = aiResult?.pairings;

    if (foundationContext) {
      const result = validateDevelopmentWineList(aiResult, entries, foundationContext);
      const imageMap = await generatePairingImages(
        result.pairings.map(p => ({ name: p.name, category: p.category })), mealContext || "wine tasting",
      );
      return res.json({
        query: { wineListText, mealContext },
        bestChoice: result.bestChoice,
        pairings: result.pairings.map(p => ({ ...p, imageUrl: imageMap.get(`wine:${p.name}`) || null })),
        foundation: result.foundation,
        compositionEvidence: "unverified", compositionNote: COMPOSITION_NOTE,
        safety: {
          result: "SAFE", message: COMPOSITION_NOTE,
          blockedTerms: [], blockedCategories: [], ambiguousTerms: [],
        },
      });
    }

    if (!bestChoice || !Array.isArray(pairings) || pairings.length === 0) {
      log("[WineListHelper] AI returned invalid results", "warn");
      return res.status(500).json({ error: "AI returned invalid results" });
    }

    const validatedPairings: any[] = [];
    for (const p of pairings) {
      const itemParsed = PairingItem.safeParse({ ...p, category: "wine", imageUrl: null });
      if (itemParsed.success) {
        validatedPairings.push(itemParsed.data);
      }
    }

    if (validatedPairings.length === 0) {
      return res.status(500).json({ error: "AI returned no valid wine entries" });
    }

    const imageMap = await generatePairingImages(
      validatedPairings.map((p) => ({ name: p.name, category: "wine" })),
      mealContext || "wine tasting"
    );

    for (const p of validatedPairings) {
      const key = `wine:${p.name}`;
      p.imageUrl = imageMap.get(key) || null;
    }

    return res.json({
      query: { wineListText, mealContext },
      bestChoice,
      pairings: validatedPairings,
      safety: {
        result: "SAFE",
        message: "Request passed safety checks",
        blockedTerms: [],
        blockedCategories: [],
        ambiguousTerms: [],
      },
    });
  } catch (error: any) {
    if (error instanceof PairingFoundationError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    log(`[WineListHelper] Unexpected error: ${error.message}`, "error");
    if (error instanceof ProtocolContextUnavailableError) {
      return res.status(error.status).json({ code: error.code, message: error.message, retryable: true });
    }
    return res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
