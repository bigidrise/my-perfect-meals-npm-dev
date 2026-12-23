import { protectRegionalContactInstructions, protectRegionalCoachResponse } from "../services/coaching/regionalContactSafety";

describe("International coaching contact protection", () => {
  test.each([
    "Please call 911 immediately.",
    "Please dial 112 immediately.",
    "Please call 000 immediately.",
    "Please call 999 immediately.",
    "Please call 111 immediately.",
  ])("preserves emergency urgency: %s", (input) => {
    expect(protectRegionalContactInstructions(input, true))
      .toBe("Please call local emergency services immediately.");
  });

  test("Spanish emergency guidance", () => {
    expect(protectRegionalContactInstructions("Por favor, llama al 911 inmediatamente.", true))
      .toBe("Por favor, llama al servicio local de emergencias inmediatamente.");
  });

  test.each([
    "Blood glucose is 400 mg/dL.",
    "Your prescribed dose is 5 mg.",
    "Follow your prescribed emergency treatment plan.",
    "Use your prescribed epinephrine autoinjector.",
    "Seek immediate medical attention.",
    "Busca atención médica inmediatamente.",
    "Drink 250 ml of water.",
  ])("preserves clinical content: %s", (input) => {
    expect(protectRegionalContactInstructions(input, true)).toBe(input);
  });

  test("combined call or text instruction", () => {
    const result = protectRegionalContactInstructions("Call or text 988 for crisis support.");
    expect(result).not.toContain("988");
    expect(result).not.toMatch(/call or contact/i);
  });

  test("formatted telephone number", () => {
    const result = protectRegionalContactInstructions("Please call (800) 555-0123.");
    expect(result).not.toMatch(/555-0123/);
  });

  test("preserves urgency and clinical measurements together", () => {
    expect(protectRegionalContactInstructions(
      "Your blood glucose is 400 mg/dL. Call 911 immediately.", true
    )).toBe(
      "Your blood glucose is 400 mg/dL. Call local emergency services immediately."
    );
  });
});

describe("Additional international contact edge cases", () => {
  test.each([
    "Call +1 800 555 0123 immediately.",
    "Dial 112 now.",
    "Llama al 112 inmediatamente.",
    "Llama o envía un mensaje de texto al 988.",
    "Text HOME to 741741.",
    "Call 13 11 14 for support.",
  ])("removes unverified contact numbers: %s", input => {
    expect(protectRegionalContactInstructions(input, true))
      .not.toMatch(/\d/);
  });

  test.each([
    "Blood glucose: 400 mg/dL.",
    "Blood pressure: 180/120 mmHg.",
    "Temperature: 39.5 degrees Celsius.",
    "Take your prescribed 0.3 mg dose.",
    "Follow your prescribed treatment plan.",
    "Call your doctor today.",
    "Call local emergency services immediately.",
    "Llama al servicio local de emergencias inmediatamente.",
  ])("preserves necessary guidance: %s", input => {
    expect(protectRegionalContactInstructions(input, true)).toBe(input);
  });
});


describe("Regional contact service separation", () => {
  test.each([
    ["Call 911 immediately.", false,
      "Call local emergency services immediately."],
    ["Call or text 988 now.", true,
      "Contact a local crisis support service now."],
    ["Call 13 11 14 for support.", true,
      "Contact a local crisis support service for support."],
    ["Llama al 112 inmediatamente.", false,
      "Llama al servicio local de emergencias inmediatamente."],
    ["Llama al 14416.", true,
      "Contacta con un servicio local de apoyo en crisis."],
  ] as const)("preserves service category: %s", (input, emergency, expected) => {
    expect(protectRegionalContactInstructions(input, emergency))
      .toBe(expected);
  });

  test("preserves separate crisis and emergency instructions", () => {
    expect(protectRegionalContactInstructions(
      "Call 988 for support. If in immediate danger, call 911.", true
    )).toBe(
      "Contact a local crisis support service for support. If in immediate danger, call local emergency services."
    );
  });
});


describe("Regional response protection", () => {
  test("unknown number in emergency guidance preserves urgency", () => {
    expect(protectRegionalContactInstructions(
      "Call 12345 immediately.", true
    )).toBe("Call local emergency services immediately.");
  });

  test("unknown number outside emergency guidance stays neutral", () => {
    expect(protectRegionalContactInstructions(
      "Call 12345.", false
    )).toBe("Contact the appropriate local service.");
  });

  test("Spanish unknown emergency number preserves urgency", () => {
    expect(protectRegionalContactInstructions(
      "Llama al 12345 inmediatamente.", true
    )).toBe("Llama al servicio local de emergencias inmediatamente.");
  });

  test("protects response fields without changing structured metadata", () => {
    const original = {
      whatIFound: "Call 911.",
      whatItCouldMean: "Call 988.",
      presentation: {
        kind: "concierge",
        message: "Call 112.",
      },
      todayPlan: {
        why: "Call 999.",
        items: [{
          horizon: "today",
          kind: "contact_care",
          text: "Call 000.",
        }],
        successMetric: "Call 111.",
        nextCheckIn: "Call 14416.",
      },
      learningOpportunity: "Call 1737.",
      meta: {
        specialization: "corner",
        confidence: "low",
        styleMode: "supportive",
        patternKeys: [],
        observersRun: [],
        redFlag: false,
      },
    } as unknown as Parameters<typeof protectRegionalCoachResponse>[0];

    const result = protectRegionalCoachResponse(original);

    const fields = [
      result.whatIFound,
      result.whatItCouldMean,
      result.presentation?.message,
      result.todayPlan.why,
      result.todayPlan.items[0].text,
      result.todayPlan.successMetric,
      result.todayPlan.nextCheckIn,
      result.learningOpportunity,
    ];

    for (const field of fields) {
      expect(field).not.toMatch(/[0-9]/);
    }

    expect(result.meta).toEqual(original.meta);
    expect(result.todayPlan.items[0].kind).toBe("contact_care");
    expect(original.whatIFound).toBe("Call 911.");
    expect(protectRegionalCoachResponse({
      ...original,
      learningOpportunity: null,
    }).learningOpportunity).toBeNull();
  });
});
