/**
 * Preserve server-supplied recipe yield, nutrition basis and evidence.
 * This is a transfer operation, not a nutrition calculator.
 * Never infer a serving yield or convert unknown nutrients to zero.
 */
export function projectChefMealBoardNutrition(meal: any) {
  const read = (field: string) => {
    if (
      meal.nutrition &&
      Object.prototype.hasOwnProperty.call(meal.nutrition, field)
    ) {
      return meal.nutrition[field];
    }

    return meal[field];
  };

  const nutrition = {
    calories: read("calories"),
    protein: read("protein"),
    carbs: read("carbs"),
    fat: read("fat"),
    starchyCarbs: read("starchyCarbs"),
    fibrousCarbs: read("fibrousCarbs"),
  };

  return {
    servings: meal.servings,
    recipeServings: meal.recipeServings,
    recipeYield: meal.recipeYield,
    consumedServings: meal.consumedServings,
    nutritionBasis: meal.nutritionBasis,
    nutritionVerification: meal.nutritionVerification,
    nutritionPrecise: meal.nutritionPrecise,
    nutritionKnown: meal.nutritionKnown,
    recipePreview: meal.recipePreview,
    nutrition,
    starchyCarbs: nutrition.starchyCarbs,
    fibrousCarbs: nutrition.fibrousCarbs,
    dietClassification: meal.dietClassification,
    substitutionNotes: meal.substitutionNotes,
    appliedProtocol: meal.appliedProtocol,
    diabeticMemory: meal.diabeticMemory,
  };
}
