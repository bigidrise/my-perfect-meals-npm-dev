import { z } from "zod";
import { exactFoodDirectiveSchema } from "./clinicalMealAuthority";
import {
  HEALTH_PROTOCOLS,
  HEALTH_PROTOCOL_SOURCES,
} from "./healthProtocolState";

/**
 * Offline protocol definition contract.
 * Registration does not activate clinical guidance or grant authority.
 */

const identifier = z.string().max(120)
  .regex(/^[a-z0-9]+(?:[-_.][a-z0-9]+)*$/);

const version = z.string().regex(/^\d+\.\d+\.\d+$/);

const references = z.array(identifier).min(1);

export const protocolLocalizationSchema = z.object({
  en: identifier,
  es: identifier,
}).strict();

export const protocolReviewSchema = z.object({
  status: z.enum([
    "research",
    "reviewed",
    "runtime_authorized",
    "retired",
  ]),
  approvalReference: identifier.optional(),
  approvedContentHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict().superRefine((review, ctx) => {
  if (
    (review.status === "reviewed" ||
      review.status === "runtime_authorized") &&
    (!review.approvalReference || !review.approvedContentHash)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Reviewed definitions require approval and content references.",
    });
  }

  if (
    review.status === "research" &&
    (review.approvalReference || review.approvedContentHash)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Research definitions cannot claim approval.",
    });
  }
});

export const protocolProfileSectionSchema = z.object({
  category: z.enum([
    "condition",
    "disease_status",
    "treatment",
    "symptoms",
    "nutrition_concerns",
    "hydration_concerns",
    "additional",
  ]),
  fieldIds: references,
  localization: protocolLocalizationSchema,
  visibilityPolicyId: identifier.optional(),
}).strict();

export const protocolRuleEffectSchema = z.union([
  z.object({
    kind: z.literal("food_directive"),
    directive: exactFoodDirectiveSchema,
  }).strict(),
  z.object({
    kind: z.literal("adaptation"),
    handlerId: identifier,
  }).strict(),
  z.object({
    kind: z.literal("adequacy"),
    policyId: identifier,
  }).strict(),
  z.object({
    kind: z.literal("hydration_claim"),
    registryDefinitionId: identifier,
  }).strict(),
  z.object({
    kind: z.literal("escalation"),
    policyId: identifier,
  }).strict(),
]);

export const protocolRuleDefinitionSchema = z.object({
  id: identifier,
  evidenceReferences: references,
  applicabilityPolicyId: identifier,
  requiredAuthorityPolicyId: identifier,
  classification: z.enum([
    "mandatory",
    "guidance",
    "optimization",
    "escalation",
  ]),
  effect: protocolRuleEffectSchema,
  explanation: protocolLocalizationSchema,
}).strict();

export const nutritionProtocolDefinitionSchema = z.object({
  id: z.enum(HEALTH_PROTOCOLS),
  version,
  profileSchemaVersion: z.number().int().positive(),
  review: protocolReviewSchema,
  activation: z.object({
    policyId: identifier,
    supportedSubjects: z.array(z.enum(["account", "household"])).min(1),
    allowedSources: z.array(z.enum(HEALTH_PROTOCOL_SOURCES)).min(1),
  }).strict(),
  profile: z.object({
    schemaId: identifier,
    sections: z.array(protocolProfileSectionSchema).min(1),
    fieldOwnershipPolicyId: identifier,
  }).strict(),
  evidenceReferences: references,
  rules: z.array(protocolRuleDefinitionSchema),
  validation: z.object({
    requiredCheckIds: references,
    requiredContractSuiteIds: references,
  }).strict(),
  localization: protocolLocalizationSchema,
}).strict();

export type NutritionProtocolDefinition =
  z.infer<typeof nutritionProtocolDefinitionSchema>;

export type ProtocolRuleDefinition =
  z.infer<typeof protocolRuleDefinitionSchema>;

export type ProtocolRuleEffect =
  z.infer<typeof protocolRuleEffectSchema>;

export type ProtocolProfileSection =
  z.infer<typeof protocolProfileSectionSchema>;
