import {
  resolveRequestLanguagePreference,
} from "./languageInstruction";

const english = {
  feature_unavailable:
    "Oncology support is currently unavailable.",
  authentication_required:
    "Authentication required.",
  read_not_authorized:
    "You are not authorized to view this client's oncology support information.",
  write_not_authorized:
    "You are not authorized to update this client's oncology support information.",
  clinical_role_required:
    "Oncology support can only be assigned by a verified physician workspace.",
  client_not_found:
    "Client not found.",
  user_not_found:
    "User not found.",
  invalid_oncology_selection:
    "Choose only valid oncology profile selections.",
  invalid_oncology_profile:
    "Review your oncology profile selections and try again.",
  physician_locked:
    "Your oncology support is managed by your care team.",
  unverified_oncology_owner:
    "Your oncology ownership could not be verified.",
  clinical_review_required:
    "Your care team must review changes to physician-directed or unattributed clinical settings.",
  retrieval_failed:
    "Unable to retrieve oncology support information.",
  update_failed:
    "Unable to update oncology support information.",
} as const;

export type OncologyDisplayKey = keyof typeof english;

const spanish: Record<OncologyDisplayKey, string> = {
  feature_unavailable:
    "El apoyo nutricional oncológico no está disponible en este momento.",
  authentication_required:
    "Se requiere autenticación.",
  read_not_authorized:
    "No tienes autorización para consultar la información de apoyo oncológico de este cliente.",
  write_not_authorized:
    "No tienes autorización para actualizar la información de apoyo oncológico de este cliente.",
  clinical_role_required:
    "Solo un espacio de trabajo médico verificado puede asignar el apoyo oncológico.",
  client_not_found:
    "No se encontró al cliente.",
  user_not_found:
    "No se encontró al usuario.",
  invalid_oncology_selection:
    "Elige únicamente opciones válidas del perfil oncológico.",
  invalid_oncology_profile:
    "Revisa las opciones de tu perfil oncológico e inténtalo de nuevo.",
  physician_locked:
    "Tu equipo de atención médica administra tu apoyo oncológico.",
  unverified_oncology_owner:
    "No se pudo verificar quién administra tu apoyo oncológico.",
  clinical_review_required:
    "Tu equipo de atención médica debe revisar los cambios en las configuraciones clínicas indicadas por un médico o cuyo responsable no se haya identificado.",
  retrieval_failed:
    "No se pudo obtener la información de apoyo oncológico.",
  update_failed:
    "No se pudo actualizar la información de apoyo oncológico.",
};

const catalogs: Record<
  string,
  Record<OncologyDisplayKey, string>
> = {
  en: english,
  es: spanish,
};

export function oncologyDisplayCopy(
  key: OncologyDisplayKey,
  preference: string | null | undefined = "auto",
): string {
  const language =
    resolveRequestLanguagePreference(preference)
      .split("-")[0]
      .toLowerCase();

  return (catalogs[language] ?? english)[key];
}
