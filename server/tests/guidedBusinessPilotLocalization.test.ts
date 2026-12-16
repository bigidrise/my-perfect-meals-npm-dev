import fs from "node:fs";
import path from "node:path";

const read = (file: string) =>
  fs.readFileSync(path.resolve(process.cwd(), file), "utf8");

const en = JSON.parse(read("client/src/i18n/locales/en.json"));
const es = JSON.parse(read("client/src/i18n/locales/es.json"));

const service = read("server/services/businessPilotGuidanceService.ts");
const component = read("client/src/components/business/GuidedBusinessPilot.tsx");

function flatten(
  value: Record<string, any>,
  prefix = ""
): Record<string, string> {
  const result: Record<string, string> = {};

  for (const [key, item] of Object.entries(value)) {
    const full = prefix ? `${prefix}.${key}` : key;

    if (typeof item === "object" && item !== null) {
      Object.assign(result, flatten(item, full));
    } else {
      result[full] = item;
    }
  }

  return result;
}

describe("Guided Business Pilot localization", () => {
  test.each([
    "guidedBusinessPilot",
    "guidedBusinessPilotContent",
  ])("%s has complete bilingual coverage", (namespace) => {
    const english = flatten(en[namespace]);
    const spanish = flatten(es[namespace]);

    expect(Object.keys(english).sort()).toEqual(
      Object.keys(spanish).sort()
    );

    for (const key of Object.keys(english)) {
      expect(typeof english[key]).toBe("string");
      expect(typeof spanish[key]).toBe("string");
      expect(english[key].trim()).not.toBe("");
      expect(spanish[key].trim()).not.toBe("");
      expect(english[key]).not.toBe(spanish[key]);

      const tokens = (text: string) =>
        (text.match(/\{\{.*?\}\}/g) || []).sort();

      expect(tokens(english[key])).toEqual(tokens(spanish[key]));
    }
  });

  test("every server assignment has matching translations", () => {
    const assignments = Array.from(
      service.matchAll(/key:\s*"(w[1-4]_[a-z0-9_]+)"/g)
    );

    const keys = Array.from(
      new Set(assignments.map((match) => match[1]))
    ).sort();

    expect(keys.length).toBeGreaterThan(0);

    for (const catalog of [en, es]) {
      expect(
        Object.keys(
          catalog.guidedBusinessPilotContent.assignments
        ).sort()
      ).toEqual(keys);
    }
  });

  test("weekly instructional content is translated", () => {
    for (const catalog of [en, es]) {
      for (const week of ["1", "2", "3", "4"]) {
        const content =
          catalog.guidedBusinessPilotContent.weeks[week];

        expect(content.title.trim()).not.toBe("");
        expect(content.goal.trim()).not.toBe("");
      }
    }
  });

  test("assignment labels and next actions use translations", () => {
    expect(component).toContain("assignmentLabel(assignment)");
    expect(component).toContain("assignmentLabel(next)");
    expect(component).toContain("guidedBusinessPilotContent.");
  });

  test("Development-only restrictions remain intact", () => {
    expect(component).toContain(
      "if (!import.meta.env.DEV) return null;"
    );

    expect(component).toContain(
      "if (import.meta.env.DEV) void loadGuidance();"
    );
  });

  test("assignment completion and booking remain intact", () => {
    expect(component).toContain(
      "body: JSON.stringify({ completed: !assignment.completed })"
    );

    expect(component).toContain(
      "href={guidance.pilotReview.bookingUrl}"
    );

    expect(component).toContain("key={assignment.key}");
  });
});
