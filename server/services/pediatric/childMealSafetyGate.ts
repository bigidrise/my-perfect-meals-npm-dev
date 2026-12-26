/**
 * Mandatory child meal restrictions, enforced without relying on the AI.
 * Restrictions come from the saved profile of every child being fed; request
 * values can only add restrictions, never remove them.
 */
import { loadOwnedActiveChildProfile } from "./authoritativeChildAccess";
import { enforceBeforeGenerate } from "./pediatricGuardrails";
import { canonicalAllergenKey, scanMealsForAllergenViolations } from "../allergyGuardrails";
import type { DevelopmentalStage } from "./pediatricStageConstants";

export interface ChildAllergy {
  allergenId: string;
  customAllergenName?: string;
  severity: string;
  emergencyMedication: boolean;
}

export interface ChildMealRestrictions {
  stage: DevelopmentalStage | undefined;
  allergies: ChildAllergy[];
  /** Food categories that must not appear in any result. */
  excluded: string[];
  conditions: string[];
  feedingNotes: string[];
}

export type ChildHardStop = "early_infant" | "pku" | "g_tube";

const STAGES = ["early_infant", "beginning_foods", "young_toddler", "toddler",
  "preschool", "early_school_age", "growing_child"];
const ALLERGEN_IDS = new Set(["peanut", "tree_nuts", "milk", "egg", "wheat", "soy", "sesame", "fish", "shellfish"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MESSAGES: Record<ChildHardStop | "failedCheck", { en: string; es: string }> = {
  early_infant: {
    en: "Babies under 6 months receive all their nutrition from breast milk or formula. We can't generate recipes for this stage. Please speak with your child's pediatrician before introducing any solid foods.",
    es: "Los bebés menores de 6 meses reciben toda su nutrición de la leche materna o la fórmula. No podemos generar recetas para esta etapa. Consulta al pediatra antes de introducir alimentos sólidos.",
  },
  pku: {
    en: "A selected child has Phenylketonuria (PKU), which requires supervision by a metabolic dietitian. We can't generate meal suggestions for this selection. Please work with your child's metabolic nutrition team.",
    es: "Uno de los niños seleccionados tiene fenilcetonuria (PKU), que requiere la supervisión de un dietista metabólico. No podemos generar sugerencias de comidas para esta selección. Consulta con el equipo de nutrición metabólica.",
  },
  g_tube: {
    en: "A selected child receives tube (enteral) nutrition. We can't generate oral meal recipes for this selection. Please follow the enteral nutrition plan from your child's dietitian.",
    es: "Uno de los niños seleccionados recibe nutrición por sonda (enteral). No podemos generar recetas orales para esta selección. Sigue el plan de nutrición enteral indicado por el dietista.",
  },
  failedCheck: {
    en: "That result didn't pass your child's safety check, so it isn't shown. Please try again or choose a different dish.",
    es: "Ese resultado no pasó la revisión de seguridad de tu hijo, así que no se muestra. Inténtalo de nuevo o elige otro plato.",
  },
};

export function childMealMessage(key: ChildHardStop | "failedCheck", language?: string | null): string {
  return MESSAGES[key][(language ?? "").toLowerCase().startsWith("es") ? "es" : "en"];
}

const list = (value: unknown): any[] => Array.isArray(value) ? value : [];
const words = (value: unknown) => String(value ?? "").toLowerCase().replace(/_/g, " ").trim();
const object = (value: any): Record<string, any> => {
  if (typeof value === "string") {
    try { return JSON.parse(value) ?? {}; } catch { return {}; }
  }
  return value && typeof value === "object" ? value : {};
};

function severity(raw: unknown): string {
  const value = words(raw);
  if (value.startsWith("preference")) return "preference_avoid";
  if (value.startsWith("suspected")) return "suspected_reaction";
  if (value === "intolerance") return "intolerance";
  if (value.startsWith("clinician")) return "clinician_elimination";
  return "confirmed_allergy";
}

function allergy(name: unknown, level: unknown, medication: unknown): ChildAllergy | null {
  const label = String(name ?? "").trim();
  if (!label) return null;
  const id = words(label).replace(/\s+/g, "_").replace(/^tree_nut$/, "tree_nuts")
    .replace(/^dairy$/, "milk").replace(/^(egg|peanut)s$/, "$1");
  return {
    ...(ALLERGEN_IDS.has(id) ? { allergenId: id } : { allergenId: "other", customAllergenName: label }),
    severity: severity(level),
    emergencyMedication: !!medication,
  };
}

/** Saved profiles hold detailed entries and an older list of names; both count. */
export function savedChildAllergies(child: any): ChildAllergy[] {
  const detailed = list(child?.allergy_details).map(entry => object(entry));
  const names = detailed.map(e => e.customAllergenName || e.allergen || e.allergenId);
  const known = new Set(names.map(words));
  return [
    ...detailed.map((e, i) => allergy(names[i], e.severity, e.epinephrinePrescribed || e.emergencyMedication || e.epiPen)),
    // A name with no detailed entry is treated as a confirmed allergy.
    ...list(child?.allergies).map(entry => typeof entry === "string"
      ? (known.has(words(entry)) ? null : allergy(entry, "confirmed_allergy", false))
      : allergy(entry?.customAllergenName || entry?.allergen || entry?.allergenId, entry?.severity, entry?.emergencyMedication)),
  ].filter(Boolean) as ChildAllergy[];
}

function underSixMonths(dateOfBirth: unknown, now: Date): boolean {
  if (!dateOfBirth) return false;
  const born = new Date(dateOfBirth as string);
  if (Number.isNaN(born.getTime())) return false;
  const sixthMonth = new Date(born);
  sixthMonth.setUTCMonth(sixthMonth.getUTCMonth() + 6);
  return now < sixthMonth;
}

export function childHardStop(children: any[], requestedStage?: unknown, now = new Date()): ChildHardStop | null {
  if (requestedStage === "early_infant" ||
      children.some(c => c.age_stage === "early_infant" || underSixMonths(c.date_of_birth, now))) {
    return "early_infant";
  }
  const conditions = children.flatMap(c => list(c.medical_conditions)).map(words);
  if (conditions.some(c => /\b(pku|phenylketonuria|hyperphenylalaninemia)\b/.test(c))) return "pku";
  if (children.some(c => c.g_tube || object(c.feeding_ability).hasFeedingTube) ||
      conditions.some(c => /\b(g[- ]?tube|gtube|feeding tube|tube feeding|gastrostomy|enteral|peg tube|ng tube|nasogastric)\b/.test(c))) {
    return "g_tube";
  }
  return null;
}

export function childMealRestrictions(children: any[], requested: ChildAllergy[] = []): ChildMealRestrictions {
  const merged = new Map<string, ChildAllergy>();
  for (const entry of [...children.flatMap(savedChildAllergies), ...requested]) {
    const key = `${entry.allergenId}:${words(entry.customAllergenName)}`;
    const current = merged.get(key);
    // A preference never downgrades an allergy recorded for another child.
    if (!current || current.severity === "preference_avoid") merged.set(key, entry);
  }
  const allergies = [...merged.values()];
  const conditions = [...new Set(children.flatMap(c => list(c.medical_conditions)).map(words).filter(Boolean))];
  const excluded = new Set(allergies.filter(a => a.severity !== "preference_avoid")
    .map(a => canonicalAllergenKey(a.customAllergenName || a.allergenId)));
  if (conditions.some(c => /c(o)?eliac|cel[ií]ac/.test(c))) excluded.add("gluten");
  const feedingNotes = children.flatMap(c => {
    const ability = object(c.feeding_ability);
    return [
      ability.textureLevel && ability.textureLevel !== "regular" ? `texture level: ${ability.textureLevel}` : "",
      ability.swallowingDifficulty ? "has swallowing difficulty" : "",
      ability.historyOfChokingOrGagging ? "history of choking or gagging" : "",
      ...list(c.feeding_concerns).map(String),
    ];
  }).filter(Boolean);
  const ranks = children.map(c => STAGES.indexOf(c.age_stage)).filter(rank => rank >= 0);
  return {
    stage: ranks.length ? STAGES[Math.min(...ranks)] as DevelopmentalStage : undefined,
    allergies, excluded: [...excluded], conditions, feedingNotes: [...new Set(feedingNotes)],
  };
}

// Labelled substitutes such as "dairy-free cheese" are not the excluded food.
const FREE_LABELS: Record<string, string> = {
  dairy: "dairy|milk", egg: "egg", eggs: "egg", gluten: "gluten|wheat", wheat: "wheat|gluten",
  peanut: "peanut|nut", peanuts: "peanut|nut", "tree nuts": "tree nut|nut", soy: "soy", sesame: "sesame",
};

function withoutSubstitutes(text: string, key: string): string {
  let result = text;
  const label = FREE_LABELS[key];
  if (label) result = result.replace(new RegExp(`\\b(?:${label})[- ]free\\s+\\p{L}+`, "giu"), " ");
  if (key === "dairy" || key === "egg" || key === "eggs") result = result.replace(/\bvegan\s+\p{L}+/giu, " ");
  if (key === "gluten" || key === "wheat") {
    result = result.replace(/\b(?:rice|corn|quinoa|buckwheat|chickpea|lentil)\s+(?:noodles|pasta|flour|bread|crackers)\b/giu, " ");
  }
  return result;
}

export interface ChildMealText {
  name?: string;
  description?: string;
  ingredients?: Array<string | { name?: string }>;
  instructions?: string | string[];
}

/** Categories or age rules a result breaks. Empty means nothing was found. */
export function childMealViolations(meal: ChildMealText, restrictions: ChildMealRestrictions): string[] {
  const ingredients = list(meal.ingredients).map(i => String(typeof i === "string" ? i : i?.name ?? ""));
  const instructions = Array.isArray(meal.instructions) ? meal.instructions.join("\n") : meal.instructions ?? "";
  const description = [meal.name, meal.description].filter(Boolean).join(". ");
  const found = restrictions.excluded.filter(key => scanMealsForAllergenViolations([{
    ingredients: ingredients.map(i => withoutSubstitutes(i, key)),
    instructions: withoutSubstitutes(instructions, key),
    description: withoutSubstitutes(description, key),
  }], [key]).unsafe.length > 0);
  if (restrictions.stage) {
    const age = enforceBeforeGenerate({
      ageStage: restrictions.stage,
      foodRequest: [description, ...ingredients].join(" "),
    });
    if (age.blocked) found.push(age.blockReason!);
  }
  return found;
}

export type ChildSubjects =
  | { ok: true; children: any[] }
  | { ok: false; status: number; error: string };

/** Loads every child named in the request, each authorized against its parent. */
export async function loadChildMealSubjects(userId: string, body: any): Promise<ChildSubjects> {
  const many = body?.childProfileIds;
  if (many !== undefined && !Array.isArray(many)) return { ok: false, status: 400, error: "Invalid child selection." };
  const ids = [...new Set([body?.childProfileId, ...(many ?? [])].filter(id => id !== undefined && id !== null && id !== ""))];
  // Never ignore a child that cannot be resolved: that would drop their restrictions.
  if (ids.length > 10 || ids.some(id => typeof id !== "string" || !UUID.test(id))) {
    return { ok: false, status: 404, error: "Child profile not found." };
  }
  try {
    const children = await Promise.all(ids.map(id => loadOwnedActiveChildProfile(userId, id as string)));
    if (children.some(child => !child)) return { ok: false, status: 404, error: "Child profile not found." };
    return { ok: true, children };
  } catch {
    return { ok: false, status: 503, error: "Child profile is temporarily unavailable. Please try again." };
  }
}
