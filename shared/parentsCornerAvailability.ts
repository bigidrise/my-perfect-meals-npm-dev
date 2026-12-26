/** Parent's Corner coaching pause. Saved profiles and conversations are untouched. */
export const PARENTS_CORNER_COACHING_AVAILABLE: boolean = false;
export const PARENTS_CORNER_PAUSE_CODE = "parents_corner_paused";

/** Add a language here to translate the notice; English is the fallback. */
const PAUSE_MESSAGES: Record<string, string> = {
  en: "Parent's Corner questions are paused while we rebuild this feature. Your child profiles and saved conversations are kept. For health or feeding concerns, contact your pediatrician. In an emergency, call your local emergency number.",
  es: "Las preguntas en Parent's Corner están en pausa mientras reconstruimos esta función. Se conservan los perfiles de tus hijos y las conversaciones guardadas. Si tienes dudas sobre salud o alimentación, consulta a tu pediatra. En una emergencia, llama al número local de emergencias.",
};

export function parentsCornerPauseMessage(language?: string | null): string {
  const base = (language ?? "").toLowerCase().split("-")[0];
  return PAUSE_MESSAGES[base] ?? PAUSE_MESSAGES.en;
}
