import { buildShareText, shareNutrition } from "@/lib/shareRecipeText";
import es from "@/i18n/locales/es.json";

const labels = { ...es.mealShare, servings: (total: number) => es.mealShare.servings.replace("{{total}}", String(total)) };
const meal = {
  name: "Pollo con arroz", servings: 2, ingredients: [{ name: "chicken", quantity: 8, unit: "oz" }],
  instructions: ["Cook the chicken.", "Serve."],
  nutrition: { calories: 1000, protein: 80, carbs: 90, starchyCarbs: 70, fibrousCarbs: 20, fat: 30 },
};

test("shared text holds the whole recipe, per serving, with carbs", () => {
  const text = buildShareText({ recipe: meal, url: "https://x.test/m/abc", labels, measurementSystem: "us", language: "es" });
  for (const part of ["Rinde 2", "Calorías: 500", "Carbohidratos: 45 g", "Carbohidratos almidonados: 35 g",
    "Carbohidratos fibrosos: 10 g", "chicken", "1. Cook the chicken.", "2. Serve.", "https://x.test/m/abc"]) {
    expect(text).toContain(part);
  }
});

test("unrecorded values are omitted, never shared as zero", () => {
  expect(shareNutrition({ name: "x", nutrition: { calories: 200 } }).values).toEqual({ calories: 200 });
});


test("plain Spanish recipe sharing retains culinary content without links or macros", () => {
  const text = buildShareText({
    recipe: {
      ...meal,
      name: "Pollo con arroz",
      servings: 1,
      ingredients: ["4 oz de pollo", "Arroz"],
      instructions: ["Cocina el pollo.", "Sirve caliente."],
    },
    url: "https://example.com/m/test",
    labels: {
      ...labels,
      servings: total => (
        total === 1
          ? es.mealShare.servings_one
          : es.mealShare.servings_other
      ).replace("{{total}}", String(total)),
    },
    measurementSystem: "us",
    language: "es",
    plainRecipe: true,
  });

  for (const expected of [
    "Pollo con arroz",
    "Rinde 1 porción",
    "4 oz de pollo",
    "Cocina el pollo.",
    "Sirve caliente."
  ]) {
    expect(text).toContain(expected);
  }

  expect(text).not.toContain("https://");
  expect(text).not.toContain("Calorías:");
  expect(text).not.toContain("My Perfect Meals");
});
