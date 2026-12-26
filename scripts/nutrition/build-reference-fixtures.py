#!/usr/bin/env python3
"""Independent nutrition reference recipes.

Expected values are plain arithmetic on USDA FoodData Central records fetched
directly from USDA (server/tests/fixtures/usdaReferenceRecords.json). Nothing
here imports or calls MPM's calculation code. Run after editing a recipe.
"""
import json
RECORDS = json.load(open("server/tests/fixtures/usdaReferenceRecords.json"))["records"]
OZ, CUP_ML, TBSP_ML, TSP_ML = 28.349523125, 236.5882365, 14.78676478125, 4.92892159375
YIELDS = [1, 2, 4, 6, 8, 12]
NUTRIENTS = ["calories", "protein", "carbs", "fat"]

def row(name, us, us_unit, metric, metric_unit, grams, record, note=None):
    return {"name": name, "us": [us, us_unit], "metric": [metric, metric_unit],
            "gramsPerServing": grams, "record": record, **({"note": note} if note else {})}

def chicken(oz):  return row("chicken breast", oz, "oz", round(oz*OZ, 6), "g", oz*OZ, "chicken_breast", "raw, boneless")
def oil(tbsp):    return row("olive oil", tbsp, "tbsp", round(tbsp*TBSP_ML, 6), "ml", tbsp*13.5, "olive_oil")
def cream(tbsp):  return row("heavy cream", tbsp, "tbsp", tbsp*15, "g", tbsp*15.0, "heavy_cream")
def onion(cup):   return row("onion", cup, "cup", cup*160, "g", cup*160.0, "onion", "raw, chopped")
def spinach(cup): return row("spinach", cup, "cup", cup*30, "g", cup*30.0, "spinach", "raw")
def ghee(g):      return row("ghee", g, "g", g, "g", float(g), "ghee", "USDA record has no household portion; weighed")
def turmeric(t):  return row("turmeric", t, "tsp", t*3, "g", t*3.0, "turmeric", "ground")
def tomato(cup):  return row("tomato sauce", cup, "cup", cup*245, "g", cup*245.0, "tomato_sauce", "canned")
def unknown(name, us, us_unit, grams, why): return row(name, us, us_unit, grams, "g", float(grams), None, why)

RECIPES = [
 ("chicken_rice_green_beans", "Chicken, rice and green beans", [
   chicken(6),
   row("dry white rice", 0.25, "cup", 46.25, "g", 46.25, "rice_white_dry", "dry weight"),
   row("green beans", 1, "cup", 100, "g", 100.0, "green_beans", "raw"),
   oil(1/3)]),
 ("beef_potato", "Beef and potato skillet", [
   row("85% lean ground beef", 5, "oz", round(5*OZ, 6), "g", 5*OZ, "ground_beef_85", "raw; all drippings kept"),
   row("potato", 1, "medium", 213, "g", 213.0, "potato", "raw"),
   onion(0.25),
   row("butter", 1, "tsp", round(TSP_ML, 6), "ml", 14.2/3, "butter")]),
 ("spinach_eggs", "Eggs with spinach", [
   row("eggs", 2, "large", 100, "g", 100.0, "egg", "raw, shelled"),
   spinach(1),
   row("butter", 1, "tbsp", round(TBSP_ML, 6), "ml", 14.2, "butter")]),
 ("chicken_tomato_cream_bowl", "Mixed bowl with oil and sauces", [
   chicken(5), tomato(0.5), cream(1),
   row("soy sauce", 1, "tsp", round(TSP_ML, 6), "ml", 5.3, "soy_sauce"),
   oil(1),
   row("cooked white rice", 1, "cup", 158, "g", 158.0, "rice_white_cooked", "cooked weight")]),
 ("dal_tadka", "Dal tadka", [
   row("dry lentils", 0.25, "cup", 48, "g", 48.0, "lentils_dry", "dry weight"),
   onion(0.25), ghee(5), turmeric(0.25),
   row("water", 1, "cup", round(CUP_ML, 6), "ml", 237.0, "water"),
   row("salt", "to taste", "", "to taste", "", 0.0, "salt")]),
 ("chicken_tikka_masala", "Chicken tikka masala (marinade eaten)", [
   chicken(6),
   row("whole milk yogurt", 0.25, "cup", 61.25, "g", 61.25, "whole_yogurt"),
   tomato(0.5), cream(1), ghee(5),
   row("ginger", 1, "tsp", 2, "g", 2.0, "ginger", "raw"),
   turmeric(0.25),
   unknown("garam masala", 1, "tsp", 2, "no exact USDA record found")]),
 ("palak_paneer", "Palak paneer", [
   unknown("paneer", 3.5, "oz", 100, "USDA survey record lists 22 g carbs per 100 g; held for dietitian review"),
   spinach(2), onion(0.25), ghee(5), cream(1)]),
 ("chicken_biryani", "Chicken biryani", [
   chicken(5),
   unknown("dry basmati rice", 0.25, "cup", 46, "no exact USDA record found; white rice not substituted"),
   onion(0.25), ghee(7), turmeric(0.25),
   unknown("garam masala", 1, "tsp", 2, "no exact USDA record found")]),
]

WATER_SALT = {"water": dict.fromkeys(NUTRIENTS, 0.0), "salt": dict.fromkeys(NUTRIENTS, 0.0)}
out = []
for key, title, rows in RECIPES:
    for r in rows:
        per = None
        if r["record"]:
            source = WATER_SALT.get(r["record"]) or RECORDS[r["record"]]["per100g"]
            per = {n: source[n] * r["gramsPerServing"] / 100 for n in NUTRIENTS}
        r["perServingNutrition"] = per
    missing = [r["name"] for r in rows if not r["record"]]
    total = {n: sum(r["perServingNutrition"][n] for r in rows if r["record"]) for n in NUTRIENTS}
    out.append({"id": key, "title": title, "complete": not missing, "unresolved": missing,
        "ingredients": rows,
        ("perServing" if not missing else "knownPerServingSubtotal"): total,
        "wholeRecipe": {str(y): {n: total[n]*y for n in NUTRIENTS} for y in YIELDS}})
json.dump({"yields": YIELDS, "recipes": out},
          open("server/tests/fixtures/nutritionReferenceRecipes.json", "w"), indent=1)
for r in out:
    v = r.get("perServing") or r["knownPerServingSubtotal"]
    print(r["id"], "complete" if r["complete"] else "INCOMPLETE " + ",".join(r["unresolved"]), {n: round(v[n], 1) for n in NUTRIENTS})
