import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { validateTranslationVerification } from "../services/translationVerification";
import { getProtectedTranslationPolicy } from "../../shared/protectedTranslationPolicy";

import {
  getawayProtectedEnglish,
  getawayApprovedTranslations,
} from "../../shared/getawayProtectedMessages";

interface ReviewEntry {
  key: string;
  sourceText: string;
  proposedTranslation: string;
  status: string;
  reviewer: string | null;
  reviewedAt: string | null;
  verification?: unknown;
}

const manifestPaths = [
  "docs/localization/clinical-review/ask-chef-getaway.es.review.json",
  "docs/localization/clinical-review/getaway-restaurant-safety.es.review.json",
  "docs/localization/clinical-review/getaway-shared-evidence.es.review.json",
  "docs/localization/clinical-review/getaway-availability.es.review.json"
];

const entries: ReviewEntry[] = manifestPaths.flatMap(path =>
  JSON.parse(readFileSync(resolve(process.cwd(), path), "utf8")).entries,
);

const manifest = new Map(entries.map(entry => [entry.key, entry]));

const normalizeSource = (source: string) =>
  source.replace("${label}", "{{label}}");

describe("Protected translation manifest integrity", () => {
  it("covers every protected manifest entry", () => {
    expect(Object.keys(getawayProtectedEnglish).sort())
      .toEqual([...manifest.keys()].sort());
  });

  it("contains no duplicate review identifiers", () => {
    expect(manifest.size).toBe(entries.length);
  });

  it.each(Object.entries(getawayProtectedEnglish))(
    "matches the reviewed English source for %s",
    (key, source) => {
      const entry = manifest.get(key);
      expect(entry).toBeDefined();
      expect(normalizeSource(entry!.sourceText)).toBe(source);
    },
  );

  it("allows only explicitly approved Spanish runtime translations", () => {
    for (const [key, runtime] of Object.entries(
      getawayApprovedTranslations.es ?? {},
    )) {
      const entry = manifest.get(key);
      expect(entry).toBeDefined();
      expect(entry!.status).toBe("approved");
      expect(entry!.reviewer?.trim()).toBeTruthy();
      expect(entry!.reviewedAt?.trim()).toBeTruthy();
      expect(runtime.sourceText).toBe(normalizeSource(entry!.sourceText));
      expect(runtime.translation).toBe(entry!.proposedTranslation);
      expect(runtime.reviewer).toBe(entry!.reviewer);
      expect(runtime.reviewedAt).toBe(entry!.reviewedAt);
      expect(entry!.verification).toBeDefined();
      const sourceText = getawayProtectedEnglish[key as keyof typeof getawayProtectedEnglish];
      const policy = getProtectedTranslationPolicy(key, sourceText);
      expect(validateTranslationVerification({
        messageKey: key,
        locale: "es",
        risk: policy.risk,
        tier: policy.tier,
        policyRegistered: policy.registered,
        sourceText,
        translation: runtime.translation,
        protectedTokens: policy.protectedTokens,
        glossaryTerms: policy.glossaryTerms,
        record: entry!.verification,
      })).toEqual({ valid: true, issues: [] });
    }
  });

  it("validates universal verification records against authoritative policy", () => {
    for (const entry of entries) {
      if (entry.verification === undefined) continue;

      expect(entry.status).toBe("approved");

      expect(Object.prototype.hasOwnProperty.call(
        getawayProtectedEnglish, entry.key,
      )).toBe(true);

      const key = entry.key as keyof typeof getawayProtectedEnglish;
      const sourceText = getawayProtectedEnglish[key];
      const policy = getProtectedTranslationPolicy(key, sourceText);

      expect(normalizeSource(entry.sourceText)).toBe(sourceText);

      const result = validateTranslationVerification({
        messageKey: entry.key,
        locale: "es",
        risk: policy.risk,
        tier: policy.tier,
        policyRegistered: policy.registered,
        sourceText,
        translation: entry.proposedTranslation,
        protectedTokens: policy.protectedTokens,
        glossaryTerms: policy.glossaryTerms,
        record: entry.verification,
      });

      expect({
        key: entry.key,
        ...result,
      }).toEqual({
        key: entry.key,
        valid: true,
        issues: [],
      });
    }
  });

  it("never activates pending protected translations", () => {
    for (const entry of entries) {
      if (entry.status !== "approved") {
        expect(Object.prototype.hasOwnProperty.call(
          getawayApprovedTranslations.es ?? {}, entry.key,
        )).toBe(false);
      }
    }
  });
});
