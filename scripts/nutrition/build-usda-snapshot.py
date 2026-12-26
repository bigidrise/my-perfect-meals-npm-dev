#!/usr/bin/env python3
"""Snapshot USDA FoodData Central records for server/data/canonicalIngredients.json.

Run manually when the catalog changes. No numbers are typed by hand: every value
and portion weight is copied from the exactly matching SR Legacy/Foundation record.
"""
import datetime, json, os, re, sys, urllib.parse, urllib.request

KEY = os.environ.get("USDA_FDC_API_KEY") or os.environ.get("USDA_API_KEY") or "DEMO_KEY"
API = "https://api.nal.usda.gov/fdc/v1"
OUT = "server/data/usdaIngredientSnapshot.json"


def get(url):
    return json.load(urllib.request.urlopen(url, timeout=30))


def words(text):
    return text.lower().replace(",", " ").split()


def record(description, fdc_id=None):
    if fdc_id:
        food = get(f"{API}/food/{fdc_id}?api_key={KEY}")
        if words(food["description"]) != words(description):
            return None, [food["description"]]
        return food, None
    query = urllib.parse.urlencode({"api_key": KEY, "query": re.sub(r"\(.*?\)|[^A-Za-z0-9, -]", " ", description),
                                    "dataType": "SR Legacy,Foundation", "pageSize": 50})
    foods = get(f"{API}/foods/search?{query}")["foods"]
    match = [f for f in foods if words(f["description"]) == words(description)]
    if not match:
        return None, [f["description"] for f in foods[:8]]
    match.sort(key=lambda f: f["dataType"] != "SR Legacy")
    return get(f"{API}/food/{match[0]['fdcId']}?api_key={KEY}"), None


snapshot = json.load(open(OUT)) if os.path.exists(OUT) else {}
failed = 0
for entry in json.load(open("server/data/canonicalIngredients.json")):
    description = entry["usda"]
    if description in snapshot:
        continue
    try:
        food, near = record(description, entry.get("fdcId"))
    except Exception as error:  # keep what was already fetched
        food, near = None, [type(error).__name__]
    if food is None:
        print("NOMATCH", entry["id"], "|", " ;; ".join(near))
        failed += 1
        continue
    amounts = {n["nutrient"]["id"]: n.get("amount") for n in food["foodNutrients"]}
    energy = next((amounts[i] for i in (1008, 2048, 2047) if amounts.get(i) is not None), None)
    macros = {"calories": energy, "protein": amounts.get(1003),
              "carbs": amounts.get(1005), "fat": amounts.get(1004)}
    if any(v is None for v in macros.values()):
        print("INCOMPLETE", entry["id"], macros)
        failed += 1
        continue
    portions = []
    for p in food.get("foodPortions", []):
        measure = p.get("modifier") or (p.get("measureUnit") or {}).get("name")
        if p.get("amount") and p.get("gramWeight") and measure:
            portions.append({"amount": p["amount"], "grams": p["gramWeight"], "measure": measure})
    snapshot[description] = {"fdcId": food["fdcId"], "dataType": food["dataType"],
                             "retrievedAt": datetime.date.today().isoformat(),
                             "macrosPer100g": macros, "portions": portions}
    json.dump(snapshot, open(OUT, "w"), indent=1, sort_keys=True)

# A household measure the composition record lacks, taken from the USDA record
# named by "portionFrom" (same food); its identifiers are kept on the portion.
for entry in json.load(open("server/data/canonicalIngredients.json")):
    source_id, target = entry.get("portionFrom"), snapshot.get(entry["usda"])
    if not source_id or not target or any(p.get("sourceFdcId") == source_id for p in target["portions"]):
        continue
    food = get(f"{API}/food/{source_id}?api_key={KEY}")
    for p in food.get("foodPortions", []):
        if p.get("portionDescription") == "1 cup" and p.get("gramWeight"):
            target["portions"].append({"amount": 1, "grams": p["gramWeight"], "measure": "cup",
                                       "sourceFdcId": source_id, "sourceDataType": food["dataType"],
                                       "sourceDescription": food["description"],
                                       "retrievedAt": datetime.date.today().isoformat()})
    json.dump(snapshot, open(OUT, "w"), indent=1, sort_keys=True)
sys.exit(1 if failed else 0)
