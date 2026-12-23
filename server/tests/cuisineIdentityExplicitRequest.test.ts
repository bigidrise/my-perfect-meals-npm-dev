import {
  buildGuestEnvelope,
  enforceBeforeGenerate,
  type UserProtocolEnvelope,
} from "../services/protocolEnvelope";
import {
  buildBehavioralMemoryPromptSection,
  type PreferenceProfile,
} from "../services/behavioralMemoryService";

function makeEnvelope(overrides: Partial<UserProtocolEnvelope> = {}): UserProtocolEnvelope {
  return {
    ...buildGuestEnvelope(),
    ...overrides,
  };
}

describe("Cuisine Identity and Explicit Meal Request Precedence", () => {
  test.each(["indian", "mexican", "mediterranean", "korean", "russian"])(
    "preserves explicit dish requests and adapts them dynamically for %s cuisine",
    cuisine => {
      const envelope = makeEnvelope({
        cuisinePreference: cuisine,
        cuisineIntensity: "balanced",
      });
      const block = enforceBeforeGenerate(envelope, {
        generatorName: "create_with_chef",
        userInput: "Steak and potatoes",
      }).combined;

      expect(block).toContain(`Cuisine: ${cuisine}`);
      expect(block).toContain("EXPLICIT CUSTOMER REQUEST PRECEDENCE");
      expect(block).toContain("culinary personalization preference, NOT an automatic dietary restriction");
      expect(block).toContain("PRESERVE the requested dish structure");
      expect(block).toContain(`adapt its seasoning, marinades, aromatics, cooking techniques, and accompaniments to ${cuisine} cuisine`);
      expect(block).toContain(`honor their explicit request over their default ${cuisine} Cuisine Identity preference`);
    }
  );

  test("keeps allergies, dietary, religious (Kosher/Halal), and clinical rules strictly above Cuisine Identity", () => {
    const envelope = makeEnvelope({
      cuisinePreference: "indian",
      cuisineIntensity: "authentic",
      allergies: ["peanuts", "shellfish"],
      dietaryIdentity: ["kosher", "halal"],
      medicalHardLimits: ["cardiac", "renal"],
    });
    const result = enforceBeforeGenerate(envelope, {
      generatorName: "create_with_chef",
      userInput: "Steak and potatoes",
    });

    expect(result.combined).toContain("AUTHENTIC WITH PROTECTION");
    expect(result.combined).not.toContain("HEALTH OPTIMIZATION SUSPENDED");
    expect(result.combined).toContain("EXPLICIT CUSTOMER REQUEST PRECEDENCE");
    expect(result.combined).toContain(
      "Mandatory allergies, dietary restrictions, religious food restrictions, SafetyGuard requirements, physician-directed parameters, clinical protocols, and nutritional targets ALWAYS remain strictly enforced"
    );
    expect(result.layers.allergies.toLowerCase()).toContain("peanuts");
    expect(result.layers.dietaryIdentity.toLowerCase()).toContain("kosher");
    expect(result.layers.dietaryIdentity.toLowerCase()).toContain("halal");
    expect(result.layers.medicalHardLimits.toLowerCase()).toContain("cardiac");
    expect(result.layers.medicalHardLimits.toLowerCase()).toContain("renal");
    expect(result.combined.indexOf(result.layers.allergies)).toBeLessThan(
      result.combined.indexOf("EXPLICIT CUSTOMER REQUEST PRECEDENCE")
    );
  });

  test("behavioral memory suppresses stale historical cuisines when explicit Cuisine Identity is active", () => {
    const profile: PreferenceProfile = {
      likes: ["chicken", "beef"],
      avoids: [],
      patterns: {
        prefersCuisines: ["Mediterranean", "Italian", "American"],
        prefersProteins: ["beef", "chicken"],
        prefersCookingMethods: ["grilled"],
        highProteinBias: true,
        lowPrepBias: false,
      },
      auditMeta: {
        evidenceCount: 10,
        profileHash: "test-hash-123",
        generatedAt: "2026-12-14T00:00:00.000Z",
      },
    };

    const withHistory = buildBehavioralMemoryPromptSection(profile);
    expect(withHistory).toContain("Tends to enjoy: Mediterranean, Italian, American cuisine");

    const suppressed = buildBehavioralMemoryPromptSection(profile, {
      suppressHistoricalCuisines: true,
    });
    expect(suppressed).not.toContain("Mediterranean");
    expect(suppressed).not.toContain("Tends to enjoy:");
    expect(suppressed).toContain("Often accepts: beef, chicken-based meals");
  });
});
