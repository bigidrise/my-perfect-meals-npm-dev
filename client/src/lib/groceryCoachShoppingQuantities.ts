import { prepareShoppingSelection } from "@shared/mealShoppingSelection";
import { prepareShoppingRecipeIngredient } from "@shared/shoppingRecipeIngredient";
import { makeIngredientMetadata, parseIngredientMetadata } from "@shared/shoppingIngredientMetadata";

export type ShoppingQuantityIssue = { index: number; name: string; original: string; unit: string };
export type ShoppingQuantityAnswer = { quantity: string; unit: string };

/** Historical recipe recovery is explicit and shopping-only; never guess an amount. */
export function groceryCoachQuantityIssues(recipe: any): ShoppingQuantityIssue[] {
  const ingredients = recipe?.shoppingCanonicalIngredients || recipe?.ingredients;
  if (!Array.isArray(ingredients)) return [];
  const issues: ShoppingQuantityIssue[] = [];
  for (const [index, raw] of ingredients.entries()) {
    try {
      prepareShoppingSelection({
        selectionId: "quantity-review", recipeName: "quantity-review", source: "grocery-coach",
        subjectKind: "human", quantityBasis: "as_listed", ingredients: [raw],
      });
    } catch {
      let prepared;
      try { prepared = prepareShoppingRecipeIngredient(raw); }
      catch { return []; }
      // A quantity form cannot repair an unidentified ingredient.
      if (!prepared.name?.trim()) return [];
      issues.push({
        index, name: prepared.name.trim(), unit: prepared.unit || "",
        original: typeof raw === "string" ? raw
          : `${raw?.quantity ?? raw?.qty ?? raw?.amount ?? raw?.amountOz ?? ""} ${prepared.unit || ""}`.trim(),
      });
    }
  }
  return issues;
}

export function applyGroceryCoachShoppingQuantities(recipe: any, answers: ShoppingQuantityAnswer[], allowBlank = false) {
  const issues = groceryCoachQuantityIssues(recipe);
  if (!issues.length || answers.length !== issues.length) throw new Error("Review ingredient amounts for Shopping.");
  const ingredients = [...(recipe.shoppingCanonicalIngredients || recipe.ingredients)];
  issues.forEach((issue, position) => {
    const answer = answers[position];
    // Left blank: the ingredient goes to Shopping as "review quantity".
    if (allowBlank && !answer.quantity.trim()) return;
    const quantity = Number(answer.quantity);
    const unit = answer.unit.trim();
    if (!answer.quantity.trim() || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1e8 || !unit || unit.length > 40) {
      throw new Error("Enter a positive amount and unit for each ingredient.");
    }
    const raw = ingredients[issue.index];
    const { quantity: _quantity, qty: _qty, amount: _amount, amountOz: _oz, ...rest } =
      typeof raw === "object" && raw !== null ? raw : {};
    const originalText = typeof raw === "string" ? raw : raw.originalText || `${issue.name}: ${issue.original}`;
    const metadata = makeIngredientMetadata({
      name: issue.name, quantity, unit, originalText,
      recipeId: String(recipe.id || recipe.mealId || recipe.shoppingOriginId || ""),
      recipeName: recipe.name || recipe.title, source: "grocery-coach",
    });
    const existing = parseIngredientMetadata(raw?.ingredientMetadata);
    ingredients[issue.index] = {
      ...rest, name: issue.name, quantity, amount: quantity, unit, originalText,
      // Preserve product identity and evidence, but do not retain an unknown
      // requirement as the current shopping contribution.
      ingredientMetadata: existing ? { ...existing, contributions: metadata.contributions } : metadata,
    };
  });
  return { ...recipe, ingredients, shoppingCanonicalIngredients: ingredients };
}
