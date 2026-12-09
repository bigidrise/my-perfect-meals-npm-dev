import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
