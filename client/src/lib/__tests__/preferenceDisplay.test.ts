/** @jest-environment jsdom */
import i18n from "@/i18n";
import { act, renderHook, cleanup } from "@testing-library/react";
import { usePreferenceDisplay } from "@/lib/preferenceDisplay";

function getCuisinePreferenceDisplay(value: string): string {
  const { result, unmount } = renderHook(() => usePreferenceDisplay());
  try {
    return result.current.getCuisinePreferenceDisplay(value);
  } finally {
    unmount();
  }
}

function getDietPreferenceDisplay(value: string): string {
  const { result, unmount } = renderHook(() => usePreferenceDisplay());
  try {
    return result.current.getDietPreferenceDisplay(value);
  } finally {
    unmount();
  }
}

const cuisines = [
  ["american", "American", "Estadounidense"],
  ["soul food", "Soul Food", "Cocina afroamericana (Soul Food)"],
  ["mexican", "Mexican", "Mexicana"],
  ["italian", "Italian", "Italiana"],
  ["indian", "Indian", "India"],
  ["chinese", "Chinese", "China"],
  ["chinese-american", "Chinese-American", "Chino-estadounidense"],
  ["japanese", "Japanese", "Japonesa"],
  ["mediterranean", "Mediterranean", "Mediterránea"],
  ["thai", "Thai", "Tailandesa"],
  ["korean", "Korean", "Coreana"],
  ["middle eastern", "Middle Eastern", "De Oriente Medio"],
  ["greek", "Greek", "Griega"],
  ["french", "French", "Francesa"],
  ["caribbean", "Caribbean", "Caribeña"],
  ["vietnamese", "Vietnamese", "Vietnamita"],
  ["ethiopian", "Ethiopian", "Etíope"],
];

const diets = [
  ["none", "No Restriction", "Sin restricciones"],
  ["low_carb", "Low Carb", "Bajo en carbohidratos"],
  ["keto", "Keto", "Cetogénica"],
  ["carnivore", "Carnivore", "Carnívora"],
  ["mediterranean", "Mediterranean", "Mediterránea"],
  ["paleo", "Paleo", "Paleo"],
  ["vegan", "Vegan", "Vegana"],
  ["vegetarian", "Vegetarian", "Vegetariana"],
  ["pescatarian", "Pescatarian", "Pescetariana"],
  ["kosher", "Kosher", "Kosher"],
  ["halal", "Halal", "Halal"],
  ["custom", "Custom", "Personalizada"],
];

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage("en");
});

test.each(cuisines)(
  "localizes cuisine %s in both languages",
  async (value, english, spanish) => {
    await i18n.changeLanguage("en");
    expect(getCuisinePreferenceDisplay(value)).toBe(english);

    await i18n.changeLanguage("es");
    expect(getCuisinePreferenceDisplay(value)).toBe(spanish);
  }
);

test.each(diets)(
  "localizes dietary preference %s in both languages",
  async (value, english, spanish) => {
    await i18n.changeLanguage("en");
    expect(getDietPreferenceDisplay(value)).toBe(english);

    await i18n.changeLanguage("es");
    expect(getDietPreferenceDisplay(value)).toBe(spanish);
  }
);

test.each([
  ["American Chinese", "Chino-estadounidense"],
  ["Chinese American", "Chino-estadounidense"],
  ["Chinese", "China"],
  ["Japanese Sushi", "Japonesa"],
  ["American Casual", "Estadounidense"],
  ["  KOREAN  ", "Coreana"],
])("normalizes cuisine alias %s", async (value, expected) => {
  await i18n.changeLanguage("es");
  expect(getCuisinePreferenceDisplay(value)).toBe(expected);
});

test.each([
  "Low Carb",
  "low-carb",
  "LOW_CARB",
  "  Low Carb  ",
])("normalizes dietary identifier %s", async value => {
  await i18n.changeLanguage("es");
  expect(getDietPreferenceDisplay(value))
    .toBe("Bajo en carbohidratos");
});

test.each(["en", "es"])(
  "preserves unknown preferences in %s",
  async language => {
    await i18n.changeLanguage(language);

    expect(getCuisinePreferenceDisplay("Regional Family Cuisine"))
      .toBe("Regional Family Cuisine");

    expect(getDietPreferenceDisplay("My Custom Food Preference"))
      .toBe("My Custom Food Preference");

    expect(getCuisinePreferenceDisplay("")).toBe("");
    expect(getDietPreferenceDisplay("")).toBe("");
  }
);

test("language switching does not modify saved preference data", async () => {
  const saved = Object.freeze({
    cuisine: "chinese-american",
    diet: "low_carb",
  });

  const before = JSON.stringify(saved);

  await i18n.changeLanguage("en");

  const { result } = renderHook(() => usePreferenceDisplay());

  expect(result.current.getCuisinePreferenceDisplay(saved.cuisine))
    .toBe("Chinese-American");
  expect(result.current.getDietPreferenceDisplay(saved.diet))
    .toBe("Low Carb");

  await act(async () => {
    await i18n.changeLanguage("es");
  });

  expect(result.current.getCuisinePreferenceDisplay(saved.cuisine))
    .toBe("Chino-estadounidense");
  expect(result.current.getDietPreferenceDisplay(saved.diet))
    .toBe("Bajo en carbohidratos");

  expect(JSON.stringify(saved)).toBe(before);
});
