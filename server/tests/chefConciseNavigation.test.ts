jest.mock("../db", () => ({ db: { execute: jest.fn(() => { throw new Error("Unexpected DB access"); }) } }));
import { runConciergeConversation } from "../services/coaching/conciergeConversation";
import { getCornerCapabilities } from "../services/coaching/capabilityRegistry";
import { COACH_DESTINATIONS, type CoachDestinationId } from "../../shared/coaching/navigation";
import { COACH_NAVIGATION_GUIDANCE, verifiedNavigationOffer } from "../../shared/coaching/navigationGuidance";
import { explicitNavigationRequest, navigationDestinationQuestion, verifiedNavigationText, verifiedFeatureDirections } from "../services/coaching/verifiedNavigation";
import type { PendingRecommendation } from "../services/coaching/conciergeNavigationState";

const environment = process.env.NODE_ENV;
afterAll(() => { process.env.NODE_ENV = environment; });
const baseline = {
  message: "A long explanation of administration is not the navigation answer the member requested.",
  memberNeed: "feature_help", responsePurpose: "answer", navigationIntent: "none",
  pendingNavigationDisposition: "clear", conciergeDecision: null, conversationMessage: null,
  handoffMessage: null, recommendationMessage: null, creatorRequest: null,
  redFlag: false, contactCare: null, careDisposition: "none",
};
const goal = { activity: "business", occasion: "unknown", restaurant: "unknown",
  specialty: "none", dishChosen: false, explicitFeatureId: null };

describe.each(["development", "production"])("%s concise navigation", runtime => {
  beforeEach(() => { process.env.NODE_ENV = runtime; });
  async function reply(input: string, overrides = {}, pendingRecommendation?: PendingRecommendation,
    tools = getCornerCapabilities(["all"])) {
    const create = jest.fn().mockResolvedValue({ choices: [{ message: {
      content: JSON.stringify({ ...baseline, ...overrides }),
    } }] });
    return runConciergeConversation({ client: { chat: { completions: { create } } } as any,
      userMessage: input, history: [], rollingContext: null, context: {},
      tools: tools as any, pendingRecommendation });
  }
  test.each(["I want to start a business with My Perfect Meals. Where do I go?", "Where do I start a business?"])(
    "%s gets one offer, not administrator explanations or a premature button", async input => {
    const result = await reply(input, {
      conciergeDecision: { mode: "food_assistance", destinationId: "business_suite", goal },
    });
    expect(result.presentation?.message).toBe(verifiedNavigationOffer("business_suite"));
    expect(result.presentation?.navigation).toMatchObject({
      state: "recommendation_pending", destinationId: "business_suite",
    });
    expect(result.presentation?.destinationId).toBeUndefined();
    expect(result.todayPlan.items).toEqual([]);
  });
  // These are response-contract tests with injected model output, not evidence
  // that a live model classified either natural-language request correctly.
  test("an ambiguous drink request preserves clarification without choosing a destination", async () => {
    const question = "Is this an everyday drink or something for your workout?";
    const result = await reply("I want a drink", {
      message: question, memberNeed: "unclear", responsePurpose: "clarify",
    });
    expect(result.presentation?.message).toBe(question);
    expect(result.presentation?.destinationId).toBeUndefined();
    expect(result.presentation?.navigation).toBeUndefined();
    expect(result.todayPlan.items).toEqual([]);
  });
  test("a classified post-workout shake gets a recommendation; an explicit open request gets the action", async () => {
    const offer = "Athlete Beverage Creator can help. Would you like to go there?";
    const offered = await reply("I need a post-workout shake", {
      message: offer,
      memberNeed: "feature_help", responsePurpose: "feature_only_offer",
      navigationIntent: "recommendation",
      conciergeDecision: { mode: "food_assistance", destinationId: "athlete_beverage_creator",
        goal: { ...goal, activity: "prepare", occasion: "beverage", specialty: "workout" } },
    });
    expect(offered.presentation?.message).toBe(offer);
    expect(offered.presentation?.destinationId).toBeUndefined();
    expect(offered.todayPlan.items).toEqual([]);
    expect(offered.presentation?.navigation).toMatchObject({
      state: "recommendation_pending", destinationId: "athlete_beverage_creator",
    });
    // A conflicting generated suggestion cannot override the accepted stored offer.
    const accepted = await reply("Open Athlete Beverage Creator", {
      conciergeDecision: { mode: "food_assistance", destinationId: "beverage_creator",
        goal: { ...goal, activity: "prepare", occasion: "beverage" } },
    });
    expect(accepted.presentation).toMatchObject({
      destinationId: "athlete_beverage_creator",
      message: verifiedNavigationText("athlete_beverage_creator"),
      navigation: { state: "direct_navigation" },
    });
    expect(accepted.todayPlan.items).toHaveLength(1);
    expect(accepted.presentation?.message).not.toMatch(/\?|would you like/i);
  });
  test("workflow help replaces long pitches with concise recommendations without truncating nutrition advice", async () => {
    const long = "Beverage Creator collects your drink preferences and servings. " +
      "It lets you choose several settings before you begin, and you can review the information on its page. " +
      "You do not need these instructions here, because the destination already provides the necessary workflow. " +
      "Would you like to go there?";
    const result = await reply("Which feature helps me make a drink?", {
      message: long, responsePurpose: "feature_only_offer", navigationIntent: "recommendation",
      conciergeDecision: { mode: "food_assistance", destinationId: "beverage_creator",
        goal: { ...goal, activity: "prepare", occasion: "beverage" } },
    });
    expect(result.presentation?.message).toBe(verifiedNavigationOffer("beverage_creator"));
    expect(result.presentation?.navigation).toMatchObject({
      state: "recommendation_pending", destinationId: "beverage_creator",
    });
    expect(result.todayPlan.items).toEqual([]);
    expect(result.presentation?.destinationId).toBeUndefined();
    const advice = "Nutrition advice should not be truncated merely to fit a navigation template. ".repeat(5).trim();
    expect((await reply("Explain this nutrition guidance.", {
      message: advice, memberNeed: "nutrition_guidance", responsePurpose: "answer",
    })).presentation?.message).toBe(advice);
  });
  test.each(Object.keys(COACH_DESTINATIONS) as CoachDestinationId[])(
    "%s gives directions on a destination question and keeps explicit opening separate", async id => {
      const name = COACH_NAVIGATION_GUIDANCE[id].aliases[0];
      const question = `Where can I find ${name}?`;
      expect(navigationDestinationQuestion(question)).toBe(id);
      expect(explicitNavigationRequest(question)).toBeUndefined();
      const offered = await reply(question, { navigationIntent: "direct_request" });
      expect(offered.presentation?.message).toBe(
        id === "dogs" || id === "cats"
          ? verifiedNavigationOffer(id)
          : `${verifiedFeatureDirections(id)} Would you like me to take you there?`
      );
      expect(offered.presentation?.destinationId).toBeUndefined();
      expect(offered.todayPlan.items).toEqual([]);
      expect(offered.presentation?.navigation?.state).toBe("recommendation_pending");
      const accepted = await reply(`Open ${name}.`);
      expect(accepted.presentation).toMatchObject({ destinationId: id,
        message: verifiedNavigationText(id),
        navigation: { state: "direct_navigation" },
      });
      expect(accepted.presentation?.message).not.toMatch(/\?|would you like|contact.*support/i);
      expect(accepted.todayPlan.items).toHaveLength(1);
    });
  test.each(Object.keys(COACH_DESTINATIONS) as CoachDestinationId[])(
    "%s direct command skips permission and returns verified directions", async id => {
      const result = await reply(`Take me to ${COACH_NAVIGATION_GUIDANCE[id].aliases[0]}.`);
      expect(result.presentation).toMatchObject({ message: verifiedNavigationText(id), destinationId: id,
        navigation: { state: "direct_navigation" } });
      expect(result.presentation?.message).not.toMatch(/\?/);
    });
  test("Business Suite uses the existing authenticated entry, not business privileges", () => {
    expect(COACH_DESTINATIONS.business_suite).toEqual({
      label: "Business Suite", route: "/business-center", access: "authenticated",
    });
    expect(verifiedNavigationText("business_suite")).toBe("You can find it under More → Business Suite.");
  });
  test("established business management offers Organization Hub without changing the starting destination", async () => {
    const result = await reply("I've already started my business. Where can I manage my organization?", {
      conciergeDecision: { mode: "food_assistance", destinationId: "business_organization",
        goal: { ...goal, activity: "manage_business" } },
    });
    expect(result.presentation?.message).toBe(verifiedNavigationOffer("business_organization"));
    expect(result.presentation?.navigation).toMatchObject({
      state: "recommendation_pending", destinationId: "business_organization",
    });
    expect(result.presentation?.destinationId).toBeUndefined();
    expect(result.todayPlan.items).toEqual([]);
    expect(COACH_DESTINATIONS.business_suite.route).toBe("/business-center");
    expect(COACH_DESTINATIONS.business_organization).toEqual({
      label: "Business Organization", route: "/business-organizations", access: "authenticated",
    });
  });
  test("a business-management offer cannot redirect its acceptance to Business Suite", async () => {
    process.env.NODE_ENV = "production";
    const offered = await reply("Where is Business Organization?");
    process.env.NODE_ENV = runtime;
    const pending = offered.presentation!.navigation as PendingRecommendation;
    const result = await reply("Yes.", {
      conciergeDecision: { mode: "food_assistance", destinationId: "business_suite", goal },
    }, pending);
    expect(result.presentation?.destinationId).toBe("business_organization");
    expect(result.presentation?.navigation).toMatchObject({
      state: "navigation_confirmed", destinationId: "business_organization", offeredAt: pending.offeredAt,
    });
  });
  test("organization management does not produce an action when unavailable", async () => {
    const result = await reply("Take me to Business Organization.", {}, undefined,
      getCornerCapabilities(["all"]).filter(tool => tool.id !== "business_organization"));
    expect(result.presentation?.destinationId).toBeUndefined();
    expect(result.presentation?.navigation).toBeUndefined();
  });
  test("care still overrides a destination question", async () => {
    const result = await reply("Where is Beverage Creator?", {
      redFlag: true, careDisposition: "emergency", contactCare: "Seek urgent medical care.",
    });
    expect(result.presentation?.destinationId).toBeUndefined();
    expect(result.presentation?.navigation).toBeUndefined();
    expect(result.meta.redFlag).toBe(true);
  });
  test("the registry contains 36 approved destinations, with no invented modal or Coming Soon routes", () => {
    expect(Object.keys(COACH_DESTINATIONS)).toHaveLength(36);
    const routes = Object.values(COACH_DESTINATIONS).map(destination => destination.route);
    for (const route of ["/lifestyle/ai-pairing-advisor", "/lifestyle/my-perfect-pregnancy"]) {
      expect(routes).not.toContain(route);
    }
    for (const name of ["AI Pairing Advisor", "My Perfect Pregnancy"]) {
      expect(explicitNavigationRequest(`Open ${name}.`)).toBeUndefined();
    }
    expect(getCornerCapabilities(["all"])).toHaveLength(36);
  });
  test.each(["recipe_maker", "medical_sources"] as const)(
    "%s uses the approved Dashboard parent without pretending to open a modal", async id => {
      expect(COACH_DESTINATIONS[id].route).toBe("/dashboard");
      expect(COACH_DESTINATIONS[id].navigationLabel).toBe("Dashboard");
      expect(verifiedNavigationOffer(id)).toContain("on Dashboard");
      const result = await reply(`Open ${COACH_DESTINATIONS[id].label}.`);
      expect(result.presentation).toMatchObject({
        destinationId: id, message: `Open Dashboard, then select ${COACH_DESTINATIONS[id].label}.`,
      });
      expect(result.presentation?.message).not.toMatch(/\?/);
    });
  test.each(Object.entries(COACH_NAVIGATION_GUIDANCE).flatMap(([id, guidance]) =>
    guidance.aliases.map(alias => [id, alias] as const)))(
    "%s alias %s retains its canonical direct action", async (id, alias) => {
      expect(explicitNavigationRequest(`Take me to ${alias}.`)).toBe(id);
    });
  test("the saved-meals question gives directions and creates a pending consent offer", async () => {
    const offered = await reply("Where can I see my saved meals?");
    expect(offered.presentation?.message).toBe(`${verifiedFeatureDirections("favorites")} Would you like me to take you there?`);
    expect(offered.presentation?.destinationId).toBeUndefined();
    expect(offered.todayPlan.items).toEqual([]);
    expect(offered.presentation?.navigation?.state).toBe("recommendation_pending");
    const accepted = await reply("Open Favorites.");
    expect(accepted.presentation).toMatchObject({
      destinationId: "favorites", message: verifiedNavigationText("favorites"),
      navigation: { state: "direct_navigation", destinationId: "favorites" },
    });
    expect(accepted.todayPlan.items).toHaveLength(1);
    expect(accepted.presentation?.message).not.toMatch(/\?|would you like/i);
    const unboundYes = await reply("Yes.");
    expect(unboundYes.presentation?.destinationId).toBeUndefined();
  });
  test.each(["Favorites", "Saved Meals"])("%s is one destination, not a duplicated saved-meal tool", async name => {
    const result = await reply(`Take me to ${name}.`);
    expect(result.presentation?.destinationId).toBe("favorites");
    expect(COACH_DESTINATIONS.favorites.route).toBe("/saved-meals");
  });
  test.each(["Smart Grocery List", "Shopping List", "Grocery List"])(
    "%s location question offers navigation and honors confirmation",
    async name => {
      const offered = await reply(`How do I get to my ${name}?`);
      expect(offered.presentation?.destinationId).toBeUndefined();
      expect(offered.presentation?.navigation).toMatchObject({
        state: "recommendation_pending",
        destinationId: "smart_grocery_list",
      });

      const pending = offered.presentation!.navigation as PendingRecommendation;
      const accepted = await reply("Yes.", {}, pending);

      expect(accepted.presentation).toMatchObject({
        destinationId: "smart_grocery_list",
        navigation: { state: "navigation_confirmed" },
      });
      expect(COACH_DESTINATIONS.smart_grocery_list.route)
        .toBe("/shopping-list-v2");
    }
  );
  test("Favorites explanation is not navigation consent", async () => {
    const answer = "Favorites is where you review meals you've saved.";
    const result = await reply("What is Favorites?", { message: answer });
    expect(result.presentation?.message).toBe(answer);
    expect(result.presentation?.navigation).toBeUndefined();
    expect(result.todayPlan.items).toEqual([]);
  });
  test.each(["pets", "dogs", "cats", "spirit_beer_wine_pairings", "wine_list_translator",
    "reduce_drinking_tool", "academy", "tips", "favorites", "daily_journal",
    "smart_grocery_list", "my_biometrics", "recipe_maker", "medical_sources"] as const)(
    "%s cannot produce an action when unavailable and does not bypass a clinical red flag", async id => {
      const name = COACH_NAVIGATION_GUIDANCE[id].aliases[0];
      const unavailable = await reply(`Take me to ${name}.`, {}, undefined,
        getCornerCapabilities(["all"]).filter(tool => tool.id !== id));
      expect(unavailable.presentation?.destinationId).toBeUndefined();
      const care = await reply(`Take me to ${name}.`, {
        redFlag: true, careDisposition: "emergency", contactCare: "Seek urgent medical care.",
      });
      expect(care.presentation?.destinationId).toBeUndefined();
      expect(care.presentation?.navigation).toBeUndefined();
      expect(care.meta.redFlag).toBe(true);
    });
  test("an unavailable destination does not acquire an offer or button", async () => {
    const result = await reply("Where is Business Suite?", {}, undefined, []);
    expect(result.presentation?.navigation).toBeUndefined();
    expect(result.presentation?.destinationId).toBeUndefined();
  });
  test("feature explanations stay distinct from destination consent", async () => {
    const answer = "Business Suite is where you start an organization or manage the organizations you can access.";
    const result = await reply("What is Business Suite used for?", { message: answer });
    expect(result.presentation?.message).toBe(answer);
    expect(result.presentation?.navigation).toBeUndefined();
    expect(result.todayPlan.items).toEqual([]);
  });
});
