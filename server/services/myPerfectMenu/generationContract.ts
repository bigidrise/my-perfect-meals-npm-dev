import { z } from "zod";
import {
  myPerfectMenuConceptSchema,
  type MyPerfectMenuCategory,
} from "@shared/myPerfectMenu";
import { culinaryIdentitySchema } from "@shared/culinaryIdentity";
import { normalizeGeneratedMenuResponse } from "./normalizeGeneratedConcepts";
import { developmentSnackRepairEnabled } from "../snackCompatibilityRepair";
import { safeSchemaIssues, type DessertDiagnosticSink } from "./dessertDiagnostics";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export const generatedMenuConceptSchema = myPerfectMenuConceptSchema
  .omit({ id: true, ideaType: true, validationDescription: true })
  .extend({ culinaryIdentity: culinaryIdentitySchema });

const dessertSourceSchema = generatedMenuConceptSchema.extend({
  description: z.string().trim().min(3).max(4000),
});

export const NO_COMPATIBLE_OPTION = "no_compatible_option:response";

const generatedMenuEnvelopeSchema = z.object({
  concepts: z.array(z.unknown()).min(1).max(8),
});

type ParsedMenuConcept = z.infer<typeof generatedMenuConceptSchema>;
type RequiredMenuConceptKeys =
  | "title" | "description" | "primaryIngredients" | "primaryProtein"
  | "produceItems" | "cuisine" | "dietaryEvidence" | "preparationMethod"
  | "signature" | "culinaryIdentity";

// The schema checks these fields, but this server tsconfig's non-strict null
// mode makes Zod infer required object properties as optional.
export type GeneratedMenuConcept =
  Omit<ParsedMenuConcept, RequiredMenuConceptKeys> &
  Required<Pick<ParsedMenuConcept, RequiredMenuConceptKeys>> & {
    validationDescription?: string;
  };

export interface ParsedGeneratedMenuCandidates {
  candidates: GeneratedMenuConcept[];
  candidateIds?: string[];
  rejectionCodes: string[];
  metadataRepairCount: number;
  repairInstructions?: string[];
}

const culinaryRepairSourceSchema = myPerfectMenuConceptSchema
  .omit({ id: true, ideaType: true, culinaryIdentity: true });
const dessertCulinaryRepairSourceSchema = culinaryRepairSourceSchema.extend({
  description: z.string().trim().min(3).max(4000),
});

function compactString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const compact = value.trim();
  return compact.length >= 1 && compact.length <= 80 ? compact : undefined;
}

function inferredTemperature(text: string): "hot" | "warm" | "room_temperature" | "chilled" | "frozen" | undefined {
  const normalized = text.toLowerCase();
  if (/\b(frozen|ice cream|sorbet)\b/.test(normalized)) return "frozen";
  if (/\b(chilled|cold|parfait)\b/.test(normalized)) return "chilled";
  if (/\b(room temperature)\b/.test(normalized)) return "room_temperature";
  if (/\b(baked|roasted|grilled|seared|sauteed|sautéed|fried|toasted|hot)\b/.test(normalized)) return "hot";
  return "warm";
}

function repairGeneratedConceptMetadata(value: unknown, dessertRepair = false): { value: unknown; repaired: boolean } {
  if (!isRecord(value)) return { value, repaired: false };
  const repaired: Record<string, unknown> = { ...value };
  let changed = false;

  if (repaired.primaryProtein === undefined ||
    (dessertRepair && typeof repaired.primaryProtein === "string" && !repaired.primaryProtein.trim())) {
    repaired.primaryProtein = null;
    changed = true;
  }
  if (repaired.produceItems === undefined) {
    repaired.produceItems = [];
    changed = true;
  }
  // Model claims are advisory, never safety evidence. Discard malformed
  // representations rather than certifying their contents or rejecting an
  // otherwise inspectable food concept.
  if (!Array.isArray(repaired.dietaryEvidence)) {
    repaired.dietaryEvidence = [];
    changed = true;
  } else if (dessertRepair && !myPerfectMenuConceptSchema.shape.dietaryEvidence.safeParse(repaired.dietaryEvidence).success) {
    // Retain valid advisory claims, but never turn malformed claims into evidence.
    repaired.dietaryEvidence = repaired.dietaryEvidence
      .filter(item => myPerfectMenuConceptSchema.shape.dietaryEvidence.element.safeParse(item).success)
      .slice(0, 8);
    changed = true;
  }
  if (dessertRepair
    ? !myPerfectMenuConceptSchema.shape.signature.safeParse(repaired.signature).success
    : !compactString(repaired.signature)) {
    const source = [repaired.title, repaired.primaryProtein, repaired.preparationMethod]
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .join("|")
      .slice(0, 180);
    if (source.length >= 5) {
      repaired.signature = source;
      changed = true;
    }
  }

  const source = (dessertRepair ? dessertCulinaryRepairSourceSchema : culinaryRepairSourceSchema).safeParse(repaired);
  if (source.success && !culinaryIdentitySchema.safeParse(repaired.culinaryIdentity).success) {
    const existing = isRecord(repaired.culinaryIdentity) ? repaired.culinaryIdentity : {};
    const temperature = compactString(existing.temperature);
    const validTemperature = ["hot", "warm", "room_temperature", "chilled", "frozen"].includes(temperature ?? "")
      ? temperature as "hot" | "warm" | "room_temperature" | "chilled" | "frozen"
      : inferredTemperature(`${source.data.title} ${source.data.preparationMethod}`);
    const definingComponents = Array.isArray(existing.definingComponents)
      ? existing.definingComponents.filter((item): item is string => Boolean(compactString(item))).slice(0, 8)
      : [];
    repaired.culinaryIdentity = {
      dishForm: compactString(existing.dishForm) ?? source.data.title,
      preparationStyle: compactString(existing.preparationStyle) ?? source.data.preparationMethod,
      ...(compactString(existing.texture) ? { texture: compactString(existing.texture) } : {}),
      ...(validTemperature ? { temperature: validTemperature } : {}),
      primaryProteinBase: dessertRepair &&
        culinaryIdentitySchema.shape.primaryProteinBase.safeParse(existing.primaryProteinBase).success
        ? existing.primaryProteinBase
        : compactString(existing.primaryProteinBase) ?? source.data.primaryProtein,
      majorStarchBase: compactString(existing.majorStarchBase) ?? null,
      flavorFamily: compactString(existing.flavorFamily) ?? source.data.cuisine,
      cuisineEvidence: compactString(existing.cuisineEvidence) ?? source.data.cuisine,
      definingComponents: definingComponents.length
        ? definingComponents
        : source.data.primaryIngredients.slice(0, 8),
    };
    changed = true;
  }
  return { value: repaired, repaired: changed };
}

export function parseGeneratedMenuCandidates(
  value: unknown,
  ideaType: MyPerfectMenuCategory,
  options?: {
    developmentDessertRepair: boolean;
    recoverMealMetadata?: boolean;
    attempt: number;
    onDiagnostic?: DessertDiagnosticSink;
  },
): ParsedGeneratedMenuCandidates {
  const dessertRepair = ideaType === "snack" &&
    options?.developmentDessertRepair === true;
  const metadataRecovery = dessertRepair ||
    options?.recoverMealMetadata === true;
  const diagnostic = dessertRepair && developmentSnackRepairEnabled()
    ? options?.onDiagnostic : undefined;
  // An explicit empty list is the contract's "no compatible idea" answer, not a
  // formatting error. It must not be fed back as a field the model has to fill.
  if (isRecord(value) && Array.isArray(value.concepts) && value.concepts.length === 0) {
    diagnostic?.({
      stage: "schema", attempt: options!.attempt, candidateId: `a${options!.attempt}:envelope`,
      outcome: "valid", repairAttempted: false, repairSucceeded: false,
    });
    return { candidates: [], rejectionCodes: [NO_COMPATIBLE_OPTION], metadataRepairCount: 0, repairInstructions: [] };
  }
  const normalized = normalizeGeneratedMenuResponse(value, ideaType,
    dessertRepair ? { preserveValidFoodIdentityFields: true } : undefined);
  const envelope = generatedMenuEnvelopeSchema.safeParse(normalized);
  if (!envelope.success) {
    diagnostic?.({
      stage: "schema", attempt: options!.attempt, candidateId: `a${options!.attempt}:envelope`,
      outcome: "invalid", repairAttempted: false, repairSucceeded: false,
      issues: safeSchemaIssues(envelope.error.issues, "after"),
    });
    return {
      candidates: [],
      rejectionCodes: envelope.error.issues.map((issue) =>
        `schema_metadata_failure:${issue.path.join(".") || "response"}`,
      ),
      metadataRepairCount: 0,
      repairInstructions: safeSchemaIssues(envelope.error.issues, "after")
        .map(issue => `${issue.path}: ${issue.rule}`),
    };
  }

  const candidates: GeneratedMenuConcept[] = [];
  const candidateIds: string[] = [];
  const rejectionCodes: string[] = [];
  const repairInstructions = new Set<string>();
  let metadataRepairCount = 0;
  for (const [index, candidate] of envelope.data.concepts.entries()) {
    const originalCandidate = isRecord(value) && Array.isArray(value.concepts)
      ? value.concepts[index] : candidate;
    const normalizationRepair = dessertRepair && isRecord(originalCandidate) && isRecord(candidate) &&
      originalCandidate.foodIdentity !== candidate.foodIdentity;
    const before = diagnostic ? generatedMenuConceptSchema.safeParse(originalCandidate) : undefined;
    const repaired = repairGeneratedConceptMetadata(candidate, metadataRecovery);
    let parsed = generatedMenuConceptSchema.safeParse(repaired.value);
    let validationDescription: string | undefined;
    if (metadataRecovery && !parsed.success) {
      const full = dessertSourceSchema.safeParse(repaired.value);
      if (full.success) {
        // Preserve the COMPLETE source for both initial and restored validation.
        // Only the card copy is shortened, using an existing complete sentence
        // or the already-validated title, never a chopped-off safety statement.
        validationDescription = full.data.description;
        const sentence = validationDescription.match(/^(.{3,180}?[.!?])(?:\s|$)/u)?.[1];
        parsed = generatedMenuConceptSchema.safeParse({
          ...full.data, description: sentence ?? full.data.title,
        });
      }
    }
    diagnostic?.({
      stage: "schema", attempt: options!.attempt, candidateId: `a${options!.attempt}:c${index + 1}`,
      outcome: parsed.success ? "valid" : "invalid",
      repairAttempted: repaired.repaired || normalizationRepair || Boolean(validationDescription),
      repairSucceeded: (repaired.repaired || normalizationRepair || Boolean(validationDescription)) && parsed.success,
      ...(validationDescription ? { displayDescriptionRecovered: true } : {}),
      issues: [
        ...(before && !before.success ? safeSchemaIssues(before.error.issues, "before") : []),
        ...(!parsed.success ? safeSchemaIssues(parsed.error.issues, "after") : []),
      ],
    });
    if (parsed.success) {
      candidateIds.push(`a${options?.attempt ?? 0}:c${index + 1}`);
      candidates.push({
        ...parsed.data,
        title: parsed.data.title,
        description: parsed.data.description,
        primaryIngredients: parsed.data.primaryIngredients,
        primaryProtein: parsed.data.primaryProtein,
        produceItems: parsed.data.produceItems,
        cuisine: parsed.data.cuisine,
        dietaryEvidence: parsed.data.dietaryEvidence,
        preparationMethod: parsed.data.preparationMethod,
        signature: parsed.data.signature,
        culinaryIdentity: parsed.data.culinaryIdentity,
        ...(validationDescription ? { validationDescription } : {}),
      });
      if (repaired.repaired || normalizationRepair || validationDescription) metadataRepairCount += 1;
    } else {
      for (const issue of safeSchemaIssues(parsed.error.issues, "after")) {
        repairInstructions.add(`concept_${index}.${issue.path}: ${issue.rule}`);
      }
      rejectionCodes.push(
        ...parsed.error.issues.map((issue) =>
          `schema_metadata_failure:concept_${index}:${issue.path.join(".") || "concept"}`,
        ),
      );
    }
  }
  return { candidates, rejectionCodes, metadataRepairCount,
    repairInstructions: [...repairInstructions],
    ...(dessertRepair ? { candidateIds } : {}) };
}

// Display-language adjectives refer to the same culinary identity. Normalize
// only known EN/ES equivalents; unknown words still participate in comparison.
// This is label equivalence, never ingredient, allergy or clinical evidence.
const CUISINE_LABEL_EQUIVALENTS: Record<string, string> = {
  tailandes: "thai", tailandesa: "thai",
  mexicano: "mexican", mexicana: "mexican",
  italiano: "italian", italiana: "italian",
  japones: "japanese", japonesa: "japanese",
  chino: "chinese", china: "chinese",
  indio: "indian", india: "indian", hindu: "indian",
  mediterraneo: "mediterranean", mediterranea: "mediterranean",
  griego: "greek", griega: "greek",
  frances: "french", francesa: "french",
  americano: "american", americana: "american", estadounidense: "american",
  caribeno: "caribbean", caribena: "caribbean",
  africano: "african", africana: "african",
  coreano: "korean", coreana: "korean",
  vietnamita: "vietnamese",
  asiatico: "asian", asiatica: "asian",
};

function cuisineTokens(value: string): string[] {
  const generic = new Set(["cuisine", "cooking", "food", "style", "inspired", "inspiration"]);
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\binspirad[oa] en\b/g, " ")
    .replace(/\bcocina de(?:l)?\b/g, " ")
    .replace(/[_-]/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((token) => token && !generic.has(token) &&
      !["cocina", "comida", "estilo", "inspirado", "inspirada", "inspiracion"].includes(token))
    .map((token) => CUISINE_LABEL_EQUIVALENTS[token] ?? token);
}

export function cuisineLabelsCompatible(actual: string, required: string): boolean {
  const actualTokens = cuisineTokens(actual);
  const requiredTokens = cuisineTokens(required);
  if (!actualTokens.length || !requiredTokens.length) return false;
  const actualSet = new Set(actualTokens);
  const requiredSet = new Set(requiredTokens);
  return (
    requiredTokens.every((token) => actualSet.has(token)) ||
    actualTokens.every((token) => requiredSet.has(token))
  );
}

export function rejectionCategory(reason: string): string {
  if (reason === NO_COMPATIBLE_OPTION) return "no_compatible_option";
  if (reason.startsWith("dietary:")) return "dietary_violation";
  if (reason.startsWith("forbidden_ingredient:")) return "allergen_or_avoidance_violation";
  if (reason.startsWith("cuisine_mismatch:")) return "cuisine_mismatch";
  if (reason.startsWith("protocol:")) return "protocol_rejection";
  if (reason.startsWith("schema_metadata_failure:")) return "schema_metadata_failure";
  if (reason.startsWith("repetition:")) return "repetition_rejection";
  if (reason.startsWith("history_uncertainty:")) return "history_evidence_required";
  if (reason.startsWith("occasion_fit:") || reason.startsWith("occasion_identity:")) return "occasion_suitability";
  return "governance_rejection";
}

export function rejectionCategoryCounts(reasons: string[]): Record<string, number> {
  return reasons.reduce<Record<string, number>>((counts, reason) => {
    const category = rejectionCategory(reason);
    counts[category] = (counts[category] ?? 0) + 1;
    return counts;
  }, {});
}