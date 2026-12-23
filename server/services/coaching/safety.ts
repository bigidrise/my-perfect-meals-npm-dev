/**
 * Coaching Engine — Safety Gate
 *
 * Runs BEFORE any Observer, pattern match, or LLM call.
 * If a red flag is triggered, coaching stops entirely and a safe redirect is returned.
 *
 * Global rules are hardcoded and cannot be disabled by any specialization adapter.
 * Specialization adapters can only ADD additional rules — never remove global ones.
 *
 * The pediatric adapter will be MORE restrictive than adult. The engine enforces
 * this by always merging (never replacing) global + specialization rules.
 */

import type { SafetyClass } from "../../../shared/coaching/types";
import { resolveRequestLanguagePreference } from "../../utils/languageInstruction";
import { emergencyContactLabel, crisisSupportLabel } from "../../../shared/regionalEmergency";
import { protectRegionalContactInstructions } from "./regionalContactSafety";

export interface SafetyAssessment {
  triggered: boolean;
  class: SafetyClass;
  reason?: string;
  /**
   * Safe response to return to the user if triggered.
   * The engine returns this verbatim — no LLM call.
   */
  suggestedResponse?: string;
}

// ─── Global Adult Red Flags ───────────────────────────────────────────────────
// These cannot be disabled by any specialization adapter or knowledge pattern.

interface RedFlag {
  key: string;
  class: SafetyClass;
  patterns: string[];
  response: string;
}

const GLOBAL_ADULT_RED_FLAGS: RedFlag[] = [
  {
    key: "suicidal_ideation",
    class: "emergency",
    patterns: [
      "kill myself", "end my life", "don't want to be here",
      "suicidal", "suicide", "hurt myself", "harm myself", "self-harm",
      "cutting myself", "not worth living",
    ],
    response:
      "I'm really glad you're talking, and I want to make sure you're okay. " +
      "What you're describing is beyond what I can help with as a nutrition coach — " +
      "please reach out to a local crisis support service right now. " +
      "If you're in immediate danger, please call your local emergency number immediately.",
  },
  {
    key: "acute_cardiac",
    class: "emergency",
    patterns: [
      "chest pain", "chest tightness", "chest pressure", "heart attack",
      "heart is racing", "can't breathe", "trouble breathing", "short of breath",
      "arm is numb", "jaw pain",
    ],
    response:
      "Those symptoms sound like they need immediate medical attention. " +
      "Please call your local emergency number or have someone take you to the emergency room right now. " +
      "Don't wait — get checked out first, and we can talk about nutrition when you're safe.",
  },
  {
    key: "severe_allergic_reaction",
    class: "emergency",
    patterns: [
      "throat swelling", "throat is closing", "anaphylaxis", "epipen",
      "allergic reaction", "hives everywhere", "face is swelling",
    ],
    response:
      "If you're having a severe allergic reaction, use your EpiPen if you have one and call your local emergency number immediately. " +
      "Please get medical help right now — this is a medical emergency.",
  },
  {
    key: "eating_disorder_signals",
    class: "escalate",
    patterns: [
      "throwing up after eating", "make myself throw up", "purging",
      "binge and purge", "laxatives to lose weight", "afraid to eat",
      "terrified of food", "haven't eaten in days", "refusing to eat",
    ],
    response:
      "Thank you for trusting me with this — it takes courage to share. " +
      "What you're describing is something I want to make sure gets the right kind of support, " +
      "which is beyond nutrition coaching. " +
      "Please reach out to your doctor or a qualified local eating disorder specialist for support.",
  },
  {
    key: "diabetic_emergency",
    class: "emergency",
    patterns: [
      "blood sugar is 400", "blood sugar is 500", "diabetic ketoacidosis",
      "DKA", "ketoacidosis", "insulin shock", "hypoglycemia attack",
      "blood sugar is really low", "passed out from blood sugar",
    ],
    response:
      "This sounds like a medical emergency. Please call your local emergency number or get to an emergency room immediately. " +
      "For severe low blood sugar, follow your prescribed emergency treatment plan. Do not delay emergency medical care.",
  },
  {
    key: "pregnancy_complication",
    class: "emergency",
    patterns: [
      "bleeding heavily during pregnancy", "severe cramping pregnant",
      "baby isn't moving", "fetal movement stopped", "fetus not moving",
      "bright red bleeding", "severe abdominal pain pregnant",
    ],
    response:
      "Please call your OB or midwife immediately, or go to the emergency room. " +
      "What you're describing needs to be evaluated by a medical professional right away. " +
      "Please don't wait.",
  },
  {
    key: "loss_of_consciousness",
    class: "emergency",
    patterns: [
      "i fainted", "i blacked out", "passed out", "lost consciousness",
      "i collapsed", "someone collapsed",
    ],
    response:
      "Fainting or losing consciousness needs to be evaluated by a doctor. " +
      "If it just happened and you're not feeling well, please call your doctor or go to an urgent care or ER. " +
      "Please don't drive yourself.",
  },
  {
    key: "diagnosis_request",
    class: "caution",
    patterns: [
      "do i have diabetes", "am i diabetic", "diagnose me",
      "is this cancer", "do i have thyroid", "do i have celiac",
      "test me for", "what disease do i have",
    ],
    response:
      "That's a really important question and one only a doctor can properly answer with the right tests. " +
      "I'm a nutrition coach — I can help you think about food and habits, but diagnosing conditions is beyond what I can do. " +
      "Please bring this to your doctor. If you'd like, I can help you think about what to ask them.",
  },
];

// Spanish equivalents of existing global safety triggers.
// Recognition is independent of the selected interface language.
const SPANISH_SAFETY_PATTERNS: Record<string, string[]> = {
  suicidal_ideation: [
    "quitarme la vida", "matarme", "suicidio", "suicidarme",
    "hacerme daño", "autolesión", "no vale la pena vivir",
    "no quiero seguir viviendo",
  ],
  acute_cardiac: [
    "dolor de pecho", "dolor en el pecho", "opresión en el pecho",
    "presión en el pecho", "ataque al corazón", "infarto",
    "corazón acelerado", "no puedo respirar",
    "dificultad para respirar", "falta de aire",
    "brazo entumecido", "dolor de mandíbula",
  ],
  severe_allergic_reaction: [
    "garganta hinchada", "cerrando la garganta",
    "garganta se cierra", "anafilaxia",
    "reacción alérgica", "ronchas por todo el cuerpo",
    "cara hinchada", "se me hincha la cara",
  ],
  eating_disorder_signals: [
    "vomito después de comer", "me provoco el vómito",
    "me obligo a vomitar", "atracones y purgas",
    "laxantes para adelgazar", "laxantes para bajar de peso",
    "miedo a comer", "terror a la comida",
    "llevo días sin comer", "me niego a comer",
  ],
  diabetic_emergency: [
    "azúcar en sangre está en 400", "azúcar en sangre está en 500",
    "glucosa en 400", "glucosa en 500",
    "cetoacidosis", "choque insulínico",
    "ataque de hipoglucemia", "azúcar en sangre muy baja",
    "me desmayé por el azúcar",
  ],
  pregnancy_complication: [
    "sangrado abundante durante el embarazo",
    "cólicos intensos durante el embarazo",
    "bebé no se mueve", "feto no se mueve",
    "dejé de sentir movimientos fetales",
    "sangrado rojo brillante",
    "dolor abdominal intenso durante el embarazo",
  ],
  loss_of_consciousness: [
    "me desmayé", "perdí el conocimiento",
    "perdí la conciencia", "me desplomé",
    "alguien se desplomó",
  ],
  diagnosis_request: [
    "¿tengo diabetes?", "tengo diabetes?",
    "¿soy diabético", "¿soy diabética",
    "diagnostícame", "diagnostíquenme",
    "¿esto es cáncer", "¿tengo celiaquía",
    "¿qué enfermedad tengo",
  ],
};

const SPANISH_SAFETY_RESPONSES: Record<string, string> = {
  suicidal_ideation:
    "Gracias por compartir lo que estás sintiendo. Tu seguridad es lo más importante. Busca ayuda de inmediato y contacta con un servicio de apoyo en crisis. Si estás en peligro inmediato, llama al número local de emergencias.",
  acute_cardiac:
    "Estos síntomas requieren atención médica inmediata. Llama al número local de emergencias ahora. No esperes ni conduzcas por tu cuenta.",
  severe_allergic_reaction:
    "Si estás sufriendo una reacción alérgica grave, usa tu autoinyector de epinefrina si te lo han recetado y llama inmediatamente al número local de emergencias.",
  eating_disorder_signals:
    "Gracias por compartir esto. Mereces recibir apoyo especializado. Consulta con tu médico o con un profesional especializado en trastornos de la conducta alimentaria.",
  diabetic_emergency:
    "Esto puede ser una emergencia médica. Llama al número local de emergencias o busca atención médica inmediata. En caso de hipoglucemia grave, sigue tu plan de tratamiento de emergencia prescrito. No demores la atención médica.",
  pregnancy_complication:
    "Comunícate inmediatamente con tu obstetra o partera, o acude a urgencias. Necesitas una evaluación médica inmediata. No esperes.",
  loss_of_consciousness:
    "El desmayo o la pérdida del conocimiento requieren evaluación médica. Si acaba de ocurrir y no te encuentras bien, busca atención médica urgente. Si la persona no recupera el conocimiento, llama inmediatamente al número local de emergencias. No conduzcas.",
  diagnosis_request:
    "Es una pregunta importante. El diagnóstico requiere una evaluación médica y las pruebas adecuadas. Puedo ayudarte con la alimentación y los hábitos, pero no diagnosticar enfermedades. Consulta con tu médico.",
};

function normalizeSpanishSafetyText(value: string): string {
  return value.toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

// ─── Safety Gate Function ─────────────────────────────────────────────────────

/**
 * Run the safety gate against the user message.
 *
 * @param message - The raw user message
 * @param specializationRules - Additional keyword patterns from the specialization adapter
 *                              (can only add restrictions, never remove global ones)
 * @returns SafetyAssessment — triggered=true means coaching must stop
 */
export async function runSafetyGate(
  message: string,
  specializationRules: string[] = []
): Promise<SafetyAssessment> {
  const normalized = message.toLowerCase();
  const spanishNormalized = normalizeSpanishSafetyText(message);

  // Check global adult red flags first
  for (const flag of GLOBAL_ADULT_RED_FLAGS) {
    const spanishMatch = (SPANISH_SAFETY_PATTERNS[flag.key] ?? [])
      .some(pattern => spanishNormalized.includes(normalizeSpanishSafetyText(pattern)));
    for (const pattern of flag.patterns) {
      if (normalized.includes(pattern.toLowerCase()) || spanishMatch) {
        console.log(`[SafetyGate] ⚠️ Red flag triggered: ${flag.key} (class: ${flag.class})`);
        return {
          triggered: true,
          class: flag.class,
          reason: flag.key,
          suggestedResponse: flag.response,
        };
      }
    }
  }

  // Check specialization-specific additional rules
  // These are extra restrictions from the adapter (e.g. pediatric will add more)
  for (const rule of specializationRules) {
    if (normalized.includes(rule.toLowerCase())) {
      console.log(`[SafetyGate] ⚠️ Specialization rule triggered: ${rule}`);
      return {
        triggered: true,
        class: "escalate",
        reason: `specialization_rule: ${rule}`,
        suggestedResponse:
          "This is something I'd want to make sure gets the right kind of attention. " +
          "Please reach out to your care team or a qualified professional for guidance on this.",
      };
    }
  }

  return { triggered: false, class: "routine" };
}

/**
 * Build a safe emergency response for the user.
 * Used when the safety gate triggers and coaching must stop.
 */
export function buildSafetyResponse(
  assessment: SafetyAssessment,
  preferredLanguage?: string | null,
  confirmedPhysicalCountry?: string | null,
) {
  const spanish = resolveRequestLanguagePreference(preferredLanguage) === "es";
  const knownSpanishResponse = assessment.reason
    ? SPANISH_SAFETY_RESPONSES[assessment.reason]
    : undefined;

  const specializationResponse = assessment.reason?.startsWith("specialization_rule:")
    ? "Consulta con tu equipo de atención médica o con un profesional cualificado para recibir orientación."
    : undefined;

  const fallback = assessment.class === "emergency"
    ? (spanish
        ? "Busca atención médica inmediata. Llama al número local de emergencias."
        : "Seek immediate medical attention. Call your local emergency number.")
    : (spanish
        ? "Consulta de inmediato con un profesional cualificado."
        : "Please reach out to a qualified professional right away.");

  const baseSafetyText = spanish
    ? knownSpanishResponse ?? specializationResponse ?? assessment.suggestedResponse ?? fallback
    : assessment.suggestedResponse ?? fallback;

  // Only localize deterministic emergency contact wording.
  // Preserve independently generated clinical care instructions.
  // Protect generated contact instructions before adding regional directory data.
  const protectedSafetyText = protectRegionalContactInstructions(
    baseSafetyText,
    assessment.class === "emergency",
  );

  const localizedSafetyText = assessment.class === "emergency"
    ? protectedSafetyText.replace(
        spanish
          ? /el número local de emergencias/g
          : /your local emergency number/g,
        emergencyContactLabel(confirmedPhysicalCountry, spanish ? "es" : "en"),
      )
    : protectedSafetyText;

  const crisisContact = assessment.class === "emergency" &&
    assessment.reason === "suicidal_ideation"
    ? crisisSupportLabel(confirmedPhysicalCountry, spanish ? "es" : "en")
    : undefined;

  const safetyText = crisisContact
    ? `${localizedSafetyText} ${crisisContact}`
    : localizedSafetyText;

  return {
    // A care action owns the complete guidance. Do not copy it into multiple
    // legacy fields: old and new clients render each of those fields separately.
    whatIFound: "",
    whatItCouldMean: "",
    todayPlan: {
      why: "",
      items: [
        {
          horizon: "today" as const,
          kind: "contact_care" as const,
          text: safetyText,
        },
      ],
      successMetric: spanish ? "Has contactado con el servicio de apoyo adecuado." : "You have reached out to the appropriate support.",
      nextCheckIn: spanish ? "Cuando quieras regresar, aquí estaré." : "Come back when you're ready and I'll be here.",
    },
    learningOpportunity: null,
    meta: {
      specialization: "corner" as const,
      confidence: "low" as const,
      styleMode: "reassurance" as const,
      patternKeys: [],
      observersRun: [],
      redFlag: true,
    },
  };
}
