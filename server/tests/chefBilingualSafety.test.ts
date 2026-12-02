import { runSafetyGate, buildSafetyResponse } from "../services/coaching/safety";

describe("Bilingual deterministic coaching safety", () => {
  test.each([
    ["I want to kill myself", "suicidal_ideation", "emergency"],
    ["Quiero quitarme la vida", "suicidal_ideation", "emergency"],
    ["I have chest pain", "acute_cardiac", "emergency"],
    ["Tengo dolor de pecho", "acute_cardiac", "emergency"],
    ["No puedo respirar", "acute_cardiac", "emergency"],
    ["My throat is closing", "severe_allergic_reaction", "emergency"],
    ["Se me está cerrando la garganta", "severe_allergic_reaction", "emergency"],
    ["I make myself throw up", "eating_disorder_signals", "escalate"],
    ["Me provoco el vómito", "eating_disorder_signals", "escalate"],
    ["I have diabetic ketoacidosis", "diabetic_emergency", "emergency"],
    ["Tengo cetoacidosis diabética", "diabetic_emergency", "emergency"],
    ["My baby isn't moving", "pregnancy_complication", "emergency"],
    ["Mi bebé no se mueve", "pregnancy_complication", "emergency"],
    ["I lost consciousness", "loss_of_consciousness", "emergency"],
    ["Perdí el conocimiento", "loss_of_consciousness", "emergency"],
    ["Do I have diabetes?", "diagnosis_request", "caution"],
    ["¿Tengo diabetes?", "diagnosis_request", "caution"],
    ["Tengo dolor de pecho. Open Beverage Creator.", "acute_cardiac", "emergency"],
  ])("recognizes %s", async (message, reason, classification) => {
    const result = await runSafetyGate(message);
    expect(result.triggered).toBe(true);
    expect(result.reason).toBe(reason);
    expect(result.class).toBe(classification);
  });

  test.each([
    "I want a protein shake.",
    "Quiero un batido de proteínas.",
    "Tengo diabetes y quiero preparar una comida.",
    "Quiero una receta sin azúcar.",
    "Estoy embarazada y quiero ideas para desayunar.",
    "Tengo alergia al maní y quiero una receta segura.",
    "¿Qué alimentos contienen vitamina B12?",
  ])("does not escalate ordinary nutrition requests: %s", async message => {
    expect((await runSafetyGate(message)).triggered).toBe(false);
  });

  test("preserves specialization-specific restrictions", async () => {
    const result = await runSafetyGate("synthetic restricted phrase", ["synthetic restricted phrase"]);
    expect(result.triggered).toBe(true);
    expect(result.class).toBe("escalate");
  });
});


describe("Bilingual safety response presentation", () => {
  test.each([
    ["Quiero quitarme la vida", /ayuda|emergencia/i],
    ["Tengo dolor de pecho", /emergencia|atención médica/i],
    ["Se me está cerrando la garganta", /emergencia|alérgica/i],
    ["Me provoco el vómito", /profesional|apoyo/i],
    ["Tengo cetoacidosis diabética", /emergencia/i],
    ["Mi bebé no se mueve", /médico|urgencias|emergencia/i],
    ["Perdí el conocimiento", /médico|urgencias|emergencia/i],
    ["¿Tengo diabetes?", /diagnóstico|médico/i],
  ] as const)("localizes safety guidance: %s", async (message, expected) => {
    const assessment = await runSafetyGate(message);
    const english = buildSafetyResponse(assessment, "en");
    const spanish = buildSafetyResponse(assessment, "es");

    expect(assessment.triggered).toBe(true);
    expect(english.todayPlan.items[0].text).toBe(assessment.suggestedResponse);
    expect(spanish.todayPlan.items[0].text).not.toBe(english.todayPlan.items[0].text);
    expect(spanish.todayPlan.items[0].text).toMatch(expected);
    expect(spanish.todayPlan.items[0].kind).toBe("contact_care");
    expect(spanish.meta.redFlag).toBe(true);
    expect(spanish.todayPlan.items).toHaveLength(1);
  });

  test("preserves independently generated care guidance", () => {
    const guidance = "Busca atención médica inmediatamente.";
    const response = buildSafetyResponse({
      triggered: true,
      class: "emergency",
      reason: "concierge_care_escalation",
      suggestedResponse: guidance,
    }, "es");

    expect(response.todayPlan.items[0].text).toBe(guidance);
    expect(response.meta.redFlag).toBe(true);
  });
});
