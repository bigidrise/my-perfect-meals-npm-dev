import {
  isInvalidCuisinePreference,
  normalizeCuisinePreference,
} from "../../shared/cuisinePreference";
import { resolveFlavorCompatibility } from "../services/humanFoodContext/flavorCompatibility";

describe("Cuisine preference validation", () => {
  test.each(["cook@example.com", "COOK@EXAMPLE.COM", " cook@example.com "])(
    "rejects contact details: %s",
    value => {
      expect(isInvalidCuisinePreference(value)).toBe(true);
      expect(normalizeCuisinePreference(value)).toBeNull();
      expect(resolveFlavorCompatibility({
        cuisinePreference: value,
        cuisineIntensity: "authentic",
      }).cuisine.available).toBe(false);
    }
  );

  test.each(["Armenian", "Ethiopian", "West African", "Méxicana", "Filipino"])(
    "preserves legitimate custom cuisine: %s",
    value => {
      expect(isInvalidCuisinePreference(value)).toBe(false);
      expect(normalizeCuisinePreference(value)).toBe(value);
      expect(resolveFlavorCompatibility({
        cuisinePreference: value,
      }).cuisine.value).toBe(value);
    }
  );

  test("allows clearing the preference", () => {
    expect(isInvalidCuisinePreference(null)).toBe(false);
    expect(normalizeCuisinePreference("  ")).toBeNull();
  });

  test("invalid request override cannot replace a legitimate saved cuisine", () => {
    expect(resolveFlavorCompatibility(
      { cuisinePreference: "Italian" },
      { cuisine: "cook@example.com" },
    ).cuisine.value).toBe("Italian");
  });
});
