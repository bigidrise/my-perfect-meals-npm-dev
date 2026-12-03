// Offline language and call-site contracts. No real account, DB or model.
jest.mock("../db", () => ({
  db: { execute: jest.fn(() => { throw new Error("Unexpected DB access"); }) }, pool: {},
}));
import fs from "node:fs";
import { requestLanguageContext } from "../utils/languageInstruction";
import { buildGuestEnvelope, enforceBeforeGenerate } from "../services/protocolEnvelope";
import { runConciergeConversation } from "../services/coaching/conciergeConversation";

function inLanguage<T>(header: string, operation: () => T): T {
  let result!: T;
  requestLanguageContext({ headers: { "x-mpm-ui-language": header } }, null, () => { result = operation(); });
  return result;
}
beforeEach(() => {
  global.fetch = jest.fn(() => { throw new Error("Unexpected external fetch"); }) as any;
});

test.each([["en", "es", false], ["es", "en", true], ["auto", "es", true], ["auto", "en", false], ["fr", "es", false]])(
  "Getaway's actual envelope language: saved=%s display=%s Spanish=%s", (saved, display, spanish) => {
    const envelope = { ...buildGuestEnvelope(), preferredLanguage: saved, allergies: ["peanuts"] };
    const before = JSON.stringify(envelope);
    const result = inLanguage(display, () => enforceBeforeGenerate(envelope, {
      generatorName: "getaway_coach", userInput: "What can I ask about at this destination?",
    }));
    expect(result.combined.includes("entirely in Spanish")).toBe(spanish);
    expect(result.combined).toContain("peanuts");
    expect(JSON.stringify(envelope)).toBe(before);
    // Call-site proof only, not a mocked route or live model-compliance claim.
    const route = fs.readFileSync("server/routes/getaway.ts", "utf8");
    expect(route).toContain("contextParts.push(enforceBeforeGenerate(protocolEnvelope, {");
    expect(route).toContain("generatorName: \"getaway_coach\"");
    expect(route).toContain("contextParts.join(\"\\n\\n\")");
    expect(route).toContain('{ role: "user", content: userPrompt }');
  },
);

test.each([["en", "es", false], ["es", "en", true], ["auto", "es", true], ["auto", "en", false], ["fr", "es", false]])(
  "Ask Chef's actual provider request: saved=%s display=%s Spanish=%s", async (saved, display, spanish) => {
    const reply = spanish ? "¿En qué puedo ayudarte con la aplicación?" : "How can I help with the app?";
    const create = jest.fn().mockResolvedValue({ choices: [{ message: { content: JSON.stringify({
      memberNeed: "feature_help", responsePurpose: "answer",
      message: reply, conversationMessage: null, recommendationMessage: null, handoffMessage: null,
      navigationIntent: "none", conciergeDecision: null, creatorRequest: null,
      redFlag: false, redFlagReason: null, contactCare: null, careDisposition: "none",
    }) } }] });
    const result = await inLanguage(display, () => runConciergeConversation({
      client: { chat: { completions: { create } } } as any,
      userMessage: "How do I use the application?", history: [], rollingContext: null,
      context: { coachingContextBlock: "Synthetic read-only context." }, tools: [], preferredLanguage: saved,
    }));
    expect(create).toHaveBeenCalledTimes(1);
    const request = create.mock.calls[0][0];
    expect(request.messages[0].content.includes("entirely in Spanish")).toBe(spanish);
    expect(result.presentation?.kind).toBe("concierge");
    expect(result.presentation?.message).toBe(reply);
    expect(result.todayPlan.items).toEqual([]);
    expect(request.response_format.type).toBe("json_schema");
    expect(request.response_format.json_schema.strict).toBe(true);
  },
);


describe("Ask Chef deterministic Spanish localization", () => {
  test("Spanish confirmation recognizes explicit consent", () => {
    const { acceptsPendingFeature } = require("../services/coaching/verifiedNavigation");
    expect(acceptsPendingFeature("Sí")).toBe(true);
    expect(acceptsPendingFeature("Sí, por favor")).toBe(true);
    expect(acceptsPendingFeature("No")).toBe(false);
    expect(acceptsPendingFeature("No lo abras")).toBe(false);
  });

  test("Spanish beverage handoff uses localized directions", () => {
    const { verifiedNavigationText } = require("../services/coaching/verifiedNavigation");
    const result = inLanguage("es", () => verifiedNavigationText("beverage_creator"));
    expect(result).toContain("Creador de Bebidas");
    expect(result).not.toContain("You can find");
  });

  test("English beverage handoff remains unchanged", () => {
    const { verifiedNavigationText } = require("../services/coaching/verifiedNavigation");
    const result = inLanguage("en", () => verifiedNavigationText("beverage_creator"));
    expect(result).toContain("Beverage Creator");
  });
});


describe("Ask Chef Spanish navigation screening", () => {
  const {
    navigationPermissionQuestion,
    screenIndependentConversation,
    screenConversationalContinuation,
  } = require("../services/coaching/conciergeReplyScreening");

  test("recognizes Spanish navigation permission questions", () => {
    expect(navigationPermissionQuestion("¿Quieres que abra el Creador de Bebidas?")).toBe(true);
    expect(navigationPermissionQuestion("¿Te gustaría que te lleve allí?")).toBe(true);
    expect(navigationPermissionQuestion("¿Quieres aprender más sobre proteínas?")).toBe(false);
  });

  test("rejects unauthorized Spanish feature references", () => {
    expect(screenIndependentConversation("Creador de Bebidas").reason).toBe("feature_reference");
    expect(screenIndependentConversation("Creador de Bebidas", "beverage_creator").reason).toBe("accepted");
  });

  test("rejects unstructured Spanish navigation instructions", () => {
    expect(screenConversationalContinuation("Abre el Creador de Bebidas.").reason).toBe("navigation_language");
  });

  test("continues blocking arbitrary links in Spanish", () => {
    expect(screenIndependentConversation("Visita https://example.com").reason).toBe("link");
  });
});

describe("Spanish recommendation lifecycle", () => {
  const { getCornerCapabilities } = require("../services/coaching/capabilityRegistry");
  const { isUnambiguousChefClosing } = require("../services/coaching/conversationReliability");
  const originalEnvironment = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalEnvironment;
  });

  const goal = {
    activity: "prepare", occasion: "beverage", restaurant: "unknown",
    specialty: "none", dishChosen: false, explicitFeatureId: null,
  };

  async function reply(input: string, overrides: Record<string, any> = {}, pendingRecommendation?: any) {
    const create = jest.fn().mockResolvedValue({
      choices: [{ message: { content: JSON.stringify({
        memberNeed: "feature_help", responsePurpose: "answer",
        message: "Puedo ayudarte con esta función.",
        conversationMessage: null, recommendationMessage: null,
        handoffMessage: null, navigationIntent: "none",
        pendingNavigationDisposition: "clear",
        conciergeDecision: null, creatorRequest: null,
        redFlag: false, redFlagReason: null, contactCare: null,
        careDisposition: "none", ...overrides,
      }) } }],
    });
    return inLanguage("es", () => runConciergeConversation({
      client: { chat: { completions: { create } } } as any,
      userMessage: input, history: [], rollingContext: null,
      context: {}, tools: getCornerCapabilities(["all"]),
      preferredLanguage: "es", pendingRecommendation,
    }));
  }

  test.each(["Sí", "Yes"])("Spanish offer followed by %s preserves the authorized destination", async consent => {
    process.env.NODE_ENV = "production";
    const offer = "El Creador de Bebidas puede ayudarte. ¿Quieres que abra el Creador de Bebidas?";
    const offered = await reply("I want a protein shake.", {
      message: offer, recommendationMessage: offer,
      responsePurpose: "feature_only_offer",
      navigationIntent: "recommendation",
      conciergeDecision: {
        mode: "food_assistance", destinationId: "beverage_creator", goal,
      },
    });

    expect(offered.presentation?.navigation).toMatchObject({
      state: "recommendation_pending", destinationId: "beverage_creator",
    });
    expect(offered.todayPlan.items).toEqual([]);

    const accepted = await reply(consent, {}, offered.presentation?.navigation);
    expect(accepted.presentation?.destinationId).toBe("beverage_creator");
    expect(accepted.presentation?.message).toContain("Creador de Bebidas");
    expect(accepted.todayPlan.items).toHaveLength(1);
  });

  test("negative consent never creates a navigation action", async () => {
    process.env.NODE_ENV = "production";
    const result = await reply("No lo abras", {}, {
      state: "recommendation_pending", destinationId: "beverage_creator",
      goal, offeredAt: new Date().toISOString(),
    });
    expect(result.todayPlan.items).toEqual([]);
    expect(result.presentation?.destinationId).toBeUndefined();
  });

  test("expired consent never creates a navigation action", async () => {
    process.env.NODE_ENV = "production";
    const result = await reply("Sí", {}, {
      state: "recommendation_pending", destinationId: "beverage_creator",
      goal, offeredAt: "2020-01-01T00:00:00.000Z",
    });
    expect(result.todayPlan.items).toEqual([]);
    expect(result.presentation?.destinationId).toBeUndefined();
  });

  test("Spanish closing does not swallow substantive requests", () => {
    expect(isUnambiguousChefClosing("Eso es todo, gracias.")).toBe(true);
    expect(isUnambiguousChefClosing("¡Adiós!")).toBe(true);
    expect(isUnambiguousChefClosing("Adiós, tengo dolor en el pecho")).toBe(false);
    expect(isUnambiguousChefClosing("Eso es todo, ¿cómo preparo una bebida?")).toBe(false);
  });
});
