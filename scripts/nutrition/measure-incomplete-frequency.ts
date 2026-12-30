/**
 * How often the shipped catalog can calculate a recipe. Offline: no database,
 * AI or network. Run: npx tsx scripts/nutrition/measure-incomplete-frequency.ts
 * Fixture recipes are ingredient lists found in test files; no customer data.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { canonicalComposition, canonicalIngredient } from "../../server/services/canonicalIngredients";
import { reconcileRecipeNutrition } from "../../server/services/recipeNutritionReconciliation";
import synthetic from "./synthetic-recipes.json";

type Row = { name: string; quantity: string; unit: string };

function fixtureRecipes() {
  const found = new Map<string, { id: string; ingredients: Row[] }>();
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []);
  const files = [...walk("server/tests"), ...walk("client/src/lib/__tests__")]
    .filter(file => !file.includes("nutritionReferenceFixtures"));
  for (const file of files) {
    const tree = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (ts.isArrayLiteralExpression(node) && node.elements.length >= 3) {
        const rows = node.elements.map(element => {
          if (!ts.isObjectLiteralExpression(element)) return null;
          const values: Record<string, string> = {};
          for (const property of element.properties) {
            if (!ts.isPropertyAssignment(property)) continue;
            const value = property.initializer;
            if (ts.isStringLiteralLike(value) || ts.isNumericLiteral(value)) values[property.name.getText(tree)] = value.text;
          }
          const quantity = values.quantity ?? values.amount;
          return values.name && quantity !== undefined && values.unit !== undefined
            ? { name: values.name, quantity, unit: values.unit } : null;
        });
        if (rows.every(Boolean)) found.set(JSON.stringify(rows), { id: path.basename(file), ingredients: rows as Row[] });
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  return [...found.values()];
}

const count = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
const top = (map: Map<string, number>) => [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
const unknownNames = new Map<string, number>();
const measures = new Map<string, number>();
const causes = new Map<string, number>();

function run(recipes: { category?: string; id: string; ingredients: Row[] }[], label: string) {
  const table: Record<string, { calculated: number; estimated: number; incomplete: number }> = {};
  for (const recipe of recipes) {
    const result = reconcileRecipeNutrition({ ingredients: recipe.ingredients }, 1) as any;
    const group = (table[recipe.category ?? label] ??= { calculated: 0, estimated: 0, incomplete: 0 });
    group[result.nutritionState as "calculated"]++;
    if (result.nutritionState === "calculated") continue;
    const unresolved: string[] = result.unresolved ?? [];
    if (!unresolved.length) count(causes, "all matched, but frying oil or carbohydrate type unresolved");
    for (const name of unresolved) {
      const row = recipe.ingredients.find(r => r.name === name)!;
      const entry = canonicalIngredient(row);
      if (!entry || !canonicalComposition(entry)) { count(unknownNames, name.toLowerCase()); count(causes, "ingredient not in catalog"); }
      else { count(measures, `${entry.id}: ${row.quantity} ${row.unit || "(no unit)"}`); count(causes, "catalog ingredient, amount not convertible"); }
    }
  }
  return table;
}

const syntheticTable = run(synthetic as any, "synthetic");
const syntheticOnly = { notInCatalog: top(unknownNames), unmeasurable: top(measures) };
const report = {
  synthetic: syntheticTable, syntheticOnly,
  fixtures: run(fixtureRecipes(), "existing test fixtures"),
  unresolvedRowsByCause: top(causes), notInCatalog: top(unknownNames), unmeasurable: top(measures),
};
console.log(JSON.stringify(report));
