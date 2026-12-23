/**
 * Normalizes cached and saved-session restaurant guide meals while preserving
 * personalized staff confirmation guidance (`medicalWaiterScript`), structured
 * `howToOrder`, ingredients, badges, and serving metadata across fresh,
 * localStorage-cached, and reopened saved sessions.
 */
export function normalizeCachedRestaurantMeals(meals: any[]): any[] {
  return meals.map((m) => {
    if (m && typeof m.meal === "object" && m.meal !== null) {
      const nestedRec = m.recommendation && typeof m.recommendation === "object" ? m.recommendation : undefined;
      const howToOrder = nestedRec?.howToOrder || (typeof m.meal.howToOrder === "object" ? m.meal.howToOrder : undefined);
      const flatOrderText = typeof m.meal.howToOrder === "string" ? m.meal.howToOrder : "";
      const medicalWaiterScript =
        nestedRec?.medicalWaiterScript ||
        m.meal.medicalWaiterScript ||
        m.medicalWaiterScript ||
        undefined;
      return {
        id: m.id || String(Math.random()),
        name: m.meal.name || "",
        meal: m.meal.name || "",
        description: m.meal.description || "",
        calories: m.meal.calories || 0,
        protein: m.meal.protein ?? m.meal.proteinGrams ?? 0,
        carbs: m.meal.carbs ?? m.meal.carbohydrateGrams ?? 0,
        starchyCarbs: m.meal.starchyCarbs ?? m.meal.starchyCarbGrams ?? undefined,
        fibrousCarbs: m.meal.fibrousCarbs ?? m.meal.fibrousCarbGrams ?? undefined,
        fat: m.meal.fat ?? m.meal.fatGrams ?? 0,
        imageUrl: m.meal.imageUrl || m.imageUrl || "",
        ingredients: Array.isArray(m.meal.ingredients) ? m.meal.ingredients : [],
        reason: nestedRec?.reason || m.meal.reason || flatOrderText || "",
        modifications:
          nestedRec?.modifications ||
          m.meal.modifications ||
          flatOrderText ||
          (m.modificationNotes || []).join(". ") ||
          "",
        askFor: howToOrder?.askFor || flatOrderText || "",
        howToOrder,
        medicalWaiterScript,
        medicalBadges: Array.isArray(m.medicalBadges)
          ? m.medicalBadges
          : Array.isArray(m.meal.medicalBadges)
            ? m.meal.medicalBadges
            : undefined,
        dietBadge: m.meal.dietBadge || "",
        serving: m.meal.serving,
        buffetItems: m.buffetItems ?? m.meal.buffetItems ?? m.meal.serving?.buffetItems,
        portionGuidance: nestedRec?.portionGuidance ?? m.meal.portionGuidance ?? m.meal.serving?.portionGuidance,
        compositionEvidence: m.compositionEvidence,
      };
    }
    return m;
  });
}
