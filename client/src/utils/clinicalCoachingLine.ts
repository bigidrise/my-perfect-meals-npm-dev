/**
 * Derives the coaching confirmation line shown below every meal card.
 * Pass the builderType (clinical mode) or source string — order of checks matters.
 * Most-specific protocols first, anti-inflammatory last (it's the default mode).
 */
export function getClinicalCoachingLine(builderTypeOrSource?: string | null, language = "en"): string {
  const es = language.toLowerCase().startsWith("es");
  const s = (builderTypeOrSource || "").toLowerCase();

  if (s.includes("oncolog") || s.includes("cancer")) {
    return es ? "Protocolo activo: Apoyo oncológico" : "Active protocol: Cancer Support";
  }
  if (s.includes("liver-disease") || s.includes("liver disease") || s.includes("liverdisease")) {
    return es ? "Protocolo activo: Enfermedad hepática" : "Active protocol: Liver Disease";
  }
  if (s.includes("liver-support") || s.includes("liver support") || s.includes("liversupport") || s.includes("liver")) {
    return es ? "Protocolo activo: Apoyo hepático" : "Active protocol: Liver Support";
  }
  if (s.includes("kidney") || s.includes("renal")) {
    return es ? "Protocolo activo: Enfermedad renal" : "Active protocol: Kidney Disease";
  }
  if (s.includes("cardiac") || s.includes("heart-failure") || s.includes("heart failure") || s.includes("heart health")) {
    return es ? "Protocolo activo: Salud cardíaca" : "Active protocol: Cardiac Health";
  }
  if (s.includes("glp1") || s.includes("glp-1")) {
    return es ? "Protocolo activo: Nutrición GLP-1" : "Active protocol: GLP-1 Nutrition";
  }
  if (s.includes("diabet")) {
    return es ? "Protocolo activo: Nutrición para la diabetes" : "Active protocol: Diabetes Nutrition";
  }
  if (s.includes("hormone-optim") || s.includes("hormone optim") || s.includes("hormoneoptim")) {
    return es ? "Protocolo activo: Optimización hormonal" : "Active protocol: Hormone Optimization";
  }
  if (s.includes("thyroid") && (s.includes("hashimoto") || s.includes("autoimmune"))) {
    return es ? "Protocolo activo: Hashimoto" : "Active protocol: Hashimoto's";
  }
  if (s.includes("hyperthyroid")) {
    return es ? "Protocolo activo: Hipertiroidismo" : "Active protocol: Hyperthyroidism";
  }
  if (s.includes("thyroid")) {
    return es ? "Protocolo activo: Apoyo tiroideo" : "Active protocol: Thyroid Support";
  }
  if (s.includes("anti") || s.includes("inflam")) {
    return es ? "Protocolo activo: Nutrición antiinflamatoria" : "Active protocol: Anti-Inflammatory Nutrition";
  }

  return es ? "Tu plan de nutrición actual" : "Your current nutrition plan";
}
