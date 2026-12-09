/**
 * Platform-wide reusable protected message resolver.
 *
 * Any My Perfect Meals feature can instantiate a fail-closed protected
 * message resolver without duplicating translation validation, placeholder
 * integrity, glossary checks, or raw-key leak prevention.
 */

import { validateTranslationIntegrity } from "./translationIntegrity";
import { getProtectedTranslationPolicy } from "./protectedTranslationPolicy";
import { validateGlossaryCompliance } from "./protectedTranslationGlossary";

export interface ApprovedProtectedTranslation {
  sourceText: string;
  translation: string;
  reviewer: string;
  reviewedAt: string;
}

export interface ProtectedMessageRequest {
  key: string;
  params?: Record<string, string | number | undefined>;
}

export type ProtectedCatalog<K extends string> = Readonly<
  Record<string, Readonly<Partial<Record<K, ApprovedProtectedTranslation>>>>
>;

export const SAFE_LOCALIZED_UNAVAILABLE_FALLBACK: Readonly<Record<string, string>> = {
  en: "Verified guidance could not be displayed in your language right now. Please try again or consult the original notice.",
  es: "No se pudo verificar esta orientación en español en este momento. Vuelve a intentarlo o consulta el aviso original.",
};

export function getSafeLocalizedUnavailableMessage(language: string): string {
  const locale = language.split("-")[0].toLowerCase();
  return Object.prototype.hasOwnProperty.call(SAFE_LOCALIZED_UNAVAILABLE_FALLBACK, locale)
    ? SAFE_LOCALIZED_UNAVAILABLE_FALLBACK[locale]
    : SAFE_LOCALIZED_UNAVAILABLE_FALLBACK.en;
}

export interface ProtectedResolverConfig<K extends string> {
  domain: string;
  englishCatalog: Readonly<Record<K, string>>;
  approvedCatalog: ProtectedCatalog<K>;
  rawKeyPrefixes?: readonly string[];
}

export interface ProtectedResolveOptions<K extends string> {
  catalog?: ProtectedCatalog<K>;
  /** When "safe_unavailable", returns a safe localized unavailability notice if a non-English protected message cannot be verified. Default "fallback" preserves caller fallbackReason. */
  onUnverified?: "fallback" | "safe_unavailable";
}

function hasOwn(object: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

export function createProtectedMessageResolver<K extends string>(
  config: ProtectedResolverConfig<K>,
) {
  const prefixes = config.rawKeyPrefixes && config.rawKeyPrefixes.length > 0
    ? config.rawKeyPrefixes
    : Array.from(
        new Set(
          Object.keys(config.englishCatalog)
            .map(key => key.split(".")[0])
            .filter(Boolean),
        ),
      );

  const escapedPrefixes = prefixes
    .map(p => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const rawKeyLeakPattern = escapedPrefixes
    ? new RegExp(`\\b(?:${escapedPrefixes})\\.[a-zA-Z][a-zA-Z0-9_]*`)
    : null;

  function resolve(
    language: string,
    message: ProtectedMessageRequest,
    fallbackReason: string,
    options?: ProtectedResolveOptions<K> | ProtectedCatalog<K>,
  ): string {
    const isOptionsObject =
      options != null &&
      typeof options === "object" &&
      ("catalog" in options || "onUnverified" in options);

    const catalog: ProtectedCatalog<K> = isOptionsObject
      ? (options as ProtectedResolveOptions<K>).catalog ?? config.approvedCatalog
      : (options as ProtectedCatalog<K> | undefined) ?? config.approvedCatalog;

    const onUnverified = isOptionsObject
      ? (options as ProtectedResolveOptions<K>).onUnverified ?? "fallback"
      : "fallback";

    const locale = language.split("-")[0].toLowerCase();
    const unverifiedReturn = () =>
      onUnverified === "safe_unavailable" && locale !== "en"
        ? getSafeLocalizedUnavailableMessage(language)
        : fallbackReason;

    if (locale === "en" || !hasOwn(catalog, locale)) {
      return unverifiedReturn();
    }

    const entries = catalog[locale];

    function approvedText(key: string): string | undefined {
      if (!hasOwn(config.englishCatalog, key) || !hasOwn(entries, key)) {
        return undefined;
      }

      const typedKey = key as K;
      const entry = entries[typedKey];
      const sourceText = config.englishCatalog[typedKey];
      const policy = getProtectedTranslationPolicy(typedKey, sourceText);

      if (
        !entry ||
        entry.sourceText !== sourceText ||
        !entry.translation.trim() ||
        !validateTranslationIntegrity({
          sourceText,
          recordedSourceText: entry.sourceText,
          translation: entry.translation,
          protectedTokens: policy.protectedTokens,
        }).valid ||
        !validateGlossaryCompliance(
          sourceText,
          entry.translation,
          locale,
          policy.glossaryTerms,
        ).valid ||
        !entry.reviewer.trim() ||
        !entry.reviewedAt.trim()
      ) {
        return undefined;
      }

      return entry.translation;
    }

    const template = approvedText(message.key);
    if (!template) return unverifiedReturn();

    const params = { ...message.params };
    let guidance = "";

    if (hasOwn(params, "labelKey")) {
      if (typeof params.labelKey !== "string") return unverifiedReturn();
      const label = approvedText(params.labelKey);
      if (!label || /\{\{|\}\}/.test(label)) return unverifiedReturn();
      params.label = label;
      delete params.labelKey;
    }

    if (hasOwn(params, "guidanceKey")) {
      if (typeof params.guidanceKey !== "string") return unverifiedReturn();
      const resolved = approvedText(params.guidanceKey);
      if (!resolved || /\{\{|\}\}/.test(resolved)) return unverifiedReturn();
      guidance = resolved;
      delete params.guidanceKey;
    }

    let missingParameter = false;

    const rendered = template.replace(
      /\{\{([a-zA-Z][a-zA-Z0-9_]*)\}\}/g,
      (placeholder, name: string) => {
        if (!hasOwn(params, name)) {
          missingParameter = true;
          return placeholder;
        }
        const value = params[name];
        if (
          !(typeof value === "string" && value.trim().length > 0) &&
          !(typeof value === "number" && Number.isFinite(value))
        ) {
          missingParameter = true;
          return placeholder;
        }
        return String(value);
      },
    );

    const result = guidance ? `${rendered.trim()} ${guidance.trim()}` : rendered;

    if (
      missingParameter ||
      !result.trim() ||
      /\{\{|\}\}/.test(result) ||
      (rawKeyLeakPattern && rawKeyLeakPattern.test(result))
    ) {
      return unverifiedReturn();
    }

    return result;
  }

  return {
    domain: config.domain,
    resolve,
  };
}
