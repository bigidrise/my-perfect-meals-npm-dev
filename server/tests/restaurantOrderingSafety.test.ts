import {
  extractSwapReplacement,
  extractActionableOrderingSafetyText,
} from "../services/restaurantOrderingSafety";

describe("Restaurant ordering safety — compound substitutions", () => {
  const cases = [
    [
      "English compound substitution",
      "olive oil instead of butter, add peanut oil",
      "olive oil, add peanut oil",
    ],
    [
      "Spanish compound substitution",
      "aceite de oliva en lugar de mantequilla, agregar aceite de cacahuate",
      "aceite de oliva, agregar aceite de cacahuate",
    ],
    [
      "Multiple arrow substitutions",
      "butter → peanut oil, fries → sweet potato",
      "peanut oil, sweet potato",
    ],
    [
      "English omission followed by addition",
      "no peanuts and add peanut oil",
      "add peanut oil",
    ],
    [
      "Spanish omission followed by addition",
      "sin mariscos pero agregar salsa de camarón",
      "agregar salsa de camarón",
    ],
  ];

  test.each(cases)("%s", (_name, input, expected) => {
    expect(extractSwapReplacement(input)).toBe(expected);
  });

  test.each(cases)(
    "%s survives modification safety extraction",
    (_name, input, expected) => {
      const result = extractActionableOrderingSafetyText({
        modifications: input,
      });
      expect(result.orderingText).toBe(expected);
    },
  );

  test.each(cases)(
    "%s survives structured swap safety extraction",
    (_name, input, expected) => {
      const result = extractActionableOrderingSafetyText({
        howToOrder: { swap: [input] },
      });
      expect(result.orderingText).toBe(expected);
    },
  );
});

describe("Additional ordering safety boundaries", () => {
  const cases: [string, string, string[]][] = [
    [
      "Multiple substitutions",
      "replace butter with peanut oil and swap fries for sweet potato",
      ["peanut oil", "sweet potato"],
    ],
    [
      "Hidden allergen in preparation",
      "no peanuts but cook in peanut oil",
      ["peanut oil"],
    ],
    [
      "Spanish preparation",
      "sin mariscos pero cocinar con salsa de camarón",
      ["camarón"],
    ],
    [
      "Unrecognized positive action",
      "without butter and drizzle with peanut oil",
      ["peanut oil"],
    ],
    [
      "Multiple arrow instructions",
      "butter → peanut oil; fries → sweet potato",
      ["peanut oil", "sweet potato"],
    ],
    [
      "Spanish compound replacement",
      "aceite de oliva en vez de mantequilla; agregar salsa de camarón",
      ["camarón"],
    ],
  ];

  test.each(cases)("%s preserves every added ingredient", (_name, input, required) => {
    const output = extractSwapReplacement(input).toLowerCase();

    for (const ingredient of required) {
      expect(output).toContain(ingredient.toLowerCase());
    }
  });
});
