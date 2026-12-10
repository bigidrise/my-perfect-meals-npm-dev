/**
 * Centralized platform-wide protected clinical & safety terminology glossary.
 *
 * Browser-safe and reusable by all My Perfect Meals features.
 * Enforces consistent, faithful translations for high-precision terms without
 * modifying clinical rules, thresholds, or enforcement logic.
 */

export interface ProtectedGlossaryTerm {
  readonly id: string;
  readonly sourcePattern: RegExp;
  readonly allowedTranslations: Readonly<Record<string, readonly RegExp[]>>;
  readonly description: string;
  /** When true, only enforced for policies that explicitly include this term ID. */
  readonly explicitOnly?: boolean;
}

export const PROTECTED_TRANSLATION_GLOSSARY: Readonly<
  Record<string, ProtectedGlossaryTerm>
> = {
  glp1: {
    id: "glp1",
    sourcePattern: /\bGLP-1\b/i,
    allowedTranslations: {
      es: [/\bGLP-1\b/],
    },
    description: "GLP-1 medication/protocol identifier must remain verbatim.",
  },
  alpha_gal: {
    id: "alpha_gal",
    sourcePattern: /\bAlpha-gal\b/i,
    allowedTranslations: {
      es: [/\balfa-gal\b/i, /\balpha-gal\b/i],
    },
    description: "Alpha-gal allergy term must be preserved accurately.",
  },
  hashimoto: {
    id: "hashimoto",
    sourcePattern: /\bHashimoto(?:'s)?\b/i,
    allowedTranslations: {
      es: [/\bHashimoto\b/i],
    },
    description: "Hashimoto's condition name must be preserved.",
  },
  anti_inflammatory: {
    id: "anti_inflammatory",
    sourcePattern: /\bAnti-Inflammatory\b/i,
    allowedTranslations: {
      es: [/\bantiinflamatori[oa]s?\b/i],
    },
    description: "Anti-Inflammatory protocol name must be faithfully rendered.",
  },
  my_perfect_pregnancy: {
    id: "my_perfect_pregnancy",
    sourcePattern: /\bMy Perfect Pregnancy\b/,
    allowedTranslations: {
      es: [/\bMi Embarazo Perfecto\b/, /\bMy Perfect Pregnancy\b/],
    },
    description: "Localized feature name with legacy compatibility for previously verified translations.",
  },
  clinical_brand: {
    id: "clinical_brand",
    sourcePattern: /\bClinical\b/,
    allowedTranslations: {
      es: [/\bClinical\b/],
    },
    description: "Tier/section proper noun 'Clinical' must remain verbatim when used as a product tier.",
    explicitOnly: true,
  },
  thyroid: {
    id: "thyroid",
    sourcePattern: /\bthyroid\b/i,
    allowedTranslations: {
      es: [/\btiroides\b/i, /\btiroide[oa]s?\b/i],
    },
    description: "Thyroid anatomical/clinical term must be preserved.",
  },
  pregnancy: {
    id: "pregnancy",
    sourcePattern: /\bpregnancy\b/i,
    allowedTranslations: {
      es: [/\bembarazo\b/i, /\bPregnancy\b/],
    },
    description: "Pregnancy clinical context must be preserved.",
  },
  allergy: {
    id: "allergy",
    sourcePattern: /\ballerg(?:y|ies|en|ens)\b/i,
    allowedTranslations: {
      es: [/\balergi(?:a|as)\b/i, /\balérgen(?:o|os)\b/i],
    },
    description: "Allergy/allergen safety term must not be weakened or omitted.",
  },
  glucose: {
    id: "glucose",
    sourcePattern: /\bglucose\b/i,
    allowedTranslations: {
      es: [/\bglucosa\b/i],
    },
    description: "Glucose clinical term must be preserved.",
  },

  listeria: {
    id: "listeria",
    sourcePattern: /\blisteria\b/i,
    allowedTranslations: {
      es: [/\blisteria\b/i],
    },
    description: "Listeria food-safety terminology must be preserved.",
    explicitOnly: true,
  },
  salmonella: {
    id: "salmonella",
    sourcePattern: /\bsalmonella\b/i,
    allowedTranslations: {
      es: [/\bsalmonella\b/i],
    },
    description: "Salmonella food-safety terminology must be preserved.",
    explicitOnly: true,
  },
  pasteurized_unpasteurized: {
    id: "pasteurized_unpasteurized",
    sourcePattern: /\b(?:unpasteurized|pasteurized)\b/i,
    allowedTranslations: {
      es: [/\bpasteurizad[oa]s?\b/i],
    },
    description: "Pasteurization terminology must be preserved; polarity requires separate verification.",
    explicitOnly: true,
  },
  mercury: {
    id: "mercury",
    sourcePattern: /\bmercury\b/i,
    allowedTranslations: {
      es: [/\bmercurio\b/i],
    },
    description: "Mercury food-safety terminology must be preserved.",
    explicitOnly: true,
  },
  iu: {
    id: "iu",
    sourcePattern: /\bIU\b/,
    allowedTranslations: {
      es: [/\bUI\b/, /\bIU\b/],
    },
    description: "International units must retain their meaning and numerical quantity.",
    explicitOnly: true,
  },
};

export type ProtectedGlossaryTermId = keyof typeof PROTECTED_TRANSLATION_GLOSSARY;

export interface GlossaryValidationResult {
  valid: boolean;
  missingTermIds: string[];
}

export function validateGlossaryCompliance(
  sourceText: string,
  translation: string,
  locale: string,
  explicitTermIds?: readonly string[],
): GlossaryValidationResult {
  const baseLocale = locale.split("-")[0].toLowerCase();
  const missingTermIds: string[] = [];

  const explicit = Boolean(explicitTermIds && explicitTermIds.length > 0);
  const termIds = explicit
    ? explicitTermIds!
    : Object.keys(PROTECTED_TRANSLATION_GLOSSARY).filter(
        id => !PROTECTED_TRANSLATION_GLOSSARY[id].explicitOnly,
      );

  for (const id of termIds) {
    const term = Object.prototype.hasOwnProperty.call(
      PROTECTED_TRANSLATION_GLOSSARY,
      id,
    )
      ? PROTECTED_TRANSLATION_GLOSSARY[id]
      : undefined;

    if (!term) {
      missingTermIds.push(id);
      continue;
    }

    if (!term.sourcePattern.test(sourceText)) continue;

    const allowed = term.allowedTranslations[baseLocale];
    if (!allowed || allowed.length === 0) continue;

    if (!allowed.some(pattern => pattern.test(translation))) {
      missingTermIds.push(id);
    }
  }

  return {
    valid: missingTermIds.length === 0,
    missingTermIds,
  };
}
