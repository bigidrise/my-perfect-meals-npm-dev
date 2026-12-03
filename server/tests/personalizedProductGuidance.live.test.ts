/**
 * Opt-in real-provider matrix. Synthetic subjects only; all DB access throws.
 * No signed-in Development UI or real customer's profile is simulated.
 */
jest.mock("../db", () => ({
  db: new Proxy({}, { get() { throw new Error("Database access forbidden in Assignment 1"); } }),
  pool: { query() { throw new Error("Database access forbidden in Assignment 1"); } },
}));
jest.mock("../services/protocolEnvelope", () => {
  const actual = jest.requireActual("../services/protocolEnvelope");
  const { guidanceProfileContext, guidanceProfiles } = jest.requireActual("./fixtures/personalizedGuidanceProfiles");
  return {
    ...actual,
    loadUserProtocolEnvelope: async (userId: string) => ({
      ...actual.buildGuestEnvelope(), userId,
      ...(guidanceProfileContext.getStore() ?? guidanceProfiles[0]).values,
    }),
  };
});
jest.mock("../services/groceryChoiceMemory", () => ({
  ...jest.requireActual("../services/groceryChoiceMemory"), developmentGroceryChoiceStore: async () => null,
}));
jest.mock("../services/productDiscovery/catalogProductInterpretation", () => ({
  interpretCatalogProduct() { throw new Error("Separate product commentary is outside Assignment 1"); },
}));
jest.mock("../services/productDiscovery/catalogShoppingOptionsDevelopment", () => {
  const actual = jest.requireActual("../services/productDiscovery/catalogShoppingOptionsDevelopment");
  const { loadUserProtocolEnvelope } = jest.requireMock("../services/protocolEnvelope");
  return {
    ...actual,
    catalogShoppingOptionsDevelopment: (userId: string, ingredient: unknown) =>
      actual.catalogShoppingOptionsDevelopment(userId, ingredient, {
        sources: {
          resolveFoodContext: async () => {
            const envelope = await loadUserProtocolEnvelope(userId);
            return {
              actorUserId: userId, subjectUserId: userId, status: "resolved", internalFingerprint: "synthetic-guidance",
              diet: { stored: envelope.dietaryIdentity, source: "profile" },
              safety: { allergies: envelope.allergies, avoidedFoods: envelope.avoidances, dislikedFoods: [], glp1MealAuthorityActive: false },
              nutrition: null, gaps: [],
            };
          },
          loadEnvelope: () => loadUserProtocolEnvelope(userId),
          activeHouseholdProfileId: async () => null,
        },
      }),
  };
});

import express from "express";
import request from "supertest";
import { analyzeProductByName } from "../services/ingredientScanService";
import { buildGuestEnvelope, scanGeneratedOutput } from "../services/protocolEnvelope";
import * as ai from "../utils/openaiSafe";
import { assertSupportedProductMedicalClaims } from "../services/productMedicalClaimPolicy";
import { guidanceProfiles, guidanceProfileContext } from "./fixtures/personalizedGuidanceProfiles";
import translateRouter from "../routes/translate";
import { translateIngredientAnalysisCopy } from "../../client/src/lib/ingredientAnalysisTranslation";

const live = process.env.ASSIGNMENT1_LIVE_CHECK === "1" ? test : test.skip;

test.each([
  ["peanut allergy", { allergies: ["peanut"] }, "Peanut butter", ["Peanuts"]],
  ["vegan diet", { dietaryIdentity: ["vegan"] }, "Cheese", ["Milk", "Rennet"]],
])("the actual final profile guard rejects a genuine %s conflict", (_name, extra, name, ingredients) => {
  const envelope = { ...buildGuestEnvelope(), userId: "synthetic-restriction", ...extra };
  expect(scanGeneratedOutput({ name, ingredients }, envelope as any, { generatorName: "grocery_product_advisor" }).passed).toBe(false);
});

live("repeated real-provider category guidance across all five synthetic profiles", async () => {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  const categories = ["peanut butter", "salad dressing", "yogurt", "cheese", "pasta sauce", "olive oil"];
  const jobs = guidanceProfiles.flatMap(profile =>
    categories.flatMap(query => [1, 2].map(repeat => ({ profile, query, repeat }))));
  const results: {
    profile: string; query: string; repeat: number; ms: number; fallback: boolean;
    attempts: number; options: number; gradeUnavailable: boolean; useful: boolean; failure?: string;
  }[] = [];
  let sample: Awaited<ReturnType<typeof analyzeProductByName>> | undefined;
  let next = 0;
  try {
    const worker = async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        await guidanceProfileContext.run(job.profile, async () => {
          const started = Date.now();
          try {
            const result = await analyzeProductByName(job.query, `synthetic-${job.profile.id}`, { memoryStore: null });
            assertSupportedProductMedicalClaims(result);
            results.push({
              profile: job.profile.id, query: job.query, repeat: job.repeat, ms: Date.now() - started,
              fallback: result.fallbackUsed, attempts: result.analysisAttempts ?? 0,
              options: result.betterAlternatives.length, gradeUnavailable: result.gradeUnavailable === true,
              useful: result.categoryGuidance === true && !result.fallbackUsed &&
                !!result.overallSummary.trim() && !/Compatibility is unknown|analysis is unavailable/.test(result.overallSummary),
              ...(result.failureReason ? { failure: result.failureReason } : {}),
            });
            if (!sample && !result.fallbackUsed) sample = result;
          } catch {
            results.push({ profile: job.profile.id, query: job.query, repeat: job.repeat,
              ms: Date.now() - started, fallback: true, attempts: 0, options: 0,
              gradeUnavailable: true, useful: false, failure: "request_failed" });
          }
        });
      }
    };
    await Promise.all([worker(), worker()]);
    console.log("ASSIGNMENT1_MATRIX", JSON.stringify(results));

    // Controlled regeneration: first response is a fault injection; only the
    // retry uses the real AI provider. Never count this as an organic rejection.
    const realChat = ai.chatJson;
    let calls = 0;
    const spy = jest.spyOn(ai, "chatJson").mockImplementation(async options => {
      if (++calls === 1) return { overallSummary: "Avoid soy during testosterone therapy." };
      return realChat(options);
    });
    let regenerated: Awaited<ReturnType<typeof analyzeProductByName>>;
    const retryStarted = Date.now();
    try {
      regenerated = await guidanceProfileContext.run(guidanceProfiles[3], () =>
        analyzeProductByName("peanut butter", "synthetic-hormone", { memoryStore: null }));
    } finally { spy.mockRestore(); }
    console.log("ASSIGNMENT1_CONTROLLED_RETRY", JSON.stringify({
      ms: Date.now() - retryStarted, attempts: regenerated!.analysisAttempts,
      fallback: regenerated!.fallbackUsed, gradeUnavailable: regenerated!.gradeUnavailable,
    }));

    // The actual translation router + existing protected text helper; no
    // authentication claim and no invented localized analysis.
    const app = express();
    app.use(express.json(), translateRouter);
    const samples = [sample!, regenerated!].filter(Boolean);
    for (const [index, result] of samples.entries()) {
      const texts = [result.overallSummary, ...result.whatMattersMost.slice(0, 2)];
      const began = Date.now();
      const translated = await translateIngredientAnalysisCopy(texts, [], async content => {
        const response = await request(app).post("/").send({ content, targetLanguage: "es" });
        expect(response.status).toBe(200);
        return response.body;
      });
      console.log("ASSIGNMENT1_SPANISH", JSON.stringify({ path: index === 0 ? "success" : "controlled_regeneration", ms: Date.now() - began, texts: texts.length }));
      expect(texts.every(text => translated[text] && translated[text] !== text)).toBe(true);
      const english = await request(app).post("/").send({ content: { text: result.overallSummary }, targetLanguage: "en" });
      expect(english.body.text).toBe(result.overallSummary);
    }
    expect(results).toHaveLength(60);
    expect(results.filter(result => !result.useful || !result.gradeUnavailable)).toEqual([]);
    expect(regenerated!.fallbackUsed).toBe(false);
    expect(regenerated!.analysisAttempts).toBe(2);
  } finally { process.env.NODE_ENV = before; }
}, 900_000);
