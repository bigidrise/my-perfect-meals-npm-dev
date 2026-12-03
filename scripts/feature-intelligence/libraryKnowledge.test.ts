import assert from "node:assert/strict";
import test from "node:test";
import { extractLibraryKnowledge } from "./libraryKnowledge";
import { getNutritionPriorityEducationEntries } from "../../shared/nutritionPriorityEducation";

test("App Library extraction resolves all educational collections", () => {
  const result = extractLibraryKnowledge(process.cwd());
  assert.equal(result.collections.length, 7);
  assert.ok(result.topics.length >= 69);
  assert.deepEqual(result.unresolved, []);
  assert.deepEqual(result.pendingDynamicCollections, []);
  assert.equal(new Set(result.topics.map(t => t.id)).size, result.topics.length);
  assert.ok(result.topics.every(t => t.title && t.sections.length > 0));
});

test("Hydration knowledge retains its medical safety boundary", () => {
  const result = extractLibraryKnowledge(process.cwd());
  const topic = result.topics.find(t => t.id === "hydration");
  assert.ok(topic);
  assert.ok(topic.sections.some(s =>
    s.heading === "Safety boundary" &&
    s.text?.includes("does not diagnose or treat illness")
  ));
});

test("Nutrition Priorities preserve active entries, citations and limitations", () => {
  const result = extractLibraryKnowledge(process.cwd());
  const entries = getNutritionPriorityEducationEntries("adult");
  const topics = result.topics.filter(t => t.id.startsWith("nutrition-priority-"));
  assert.equal(topics.length, entries.length);
  for (const entry of entries) {
    const topic = topics.find(t => t.id === `nutrition-priority-${entry.id}`);
    assert.ok(topic);
    assert.equal(topic.audience, "adult");
    assert.deepEqual(topic.citations, entry.citations);
    assert.deepEqual(
      topic.sections.find(s => s.heading === "Important limitations")?.list,
      entry.limitations
    );
  }
});

test("App Library knowledge is deterministic and grants no runtime authority", () => {
  const first = extractLibraryKnowledge(process.cwd());
  const second = extractLibraryKnowledge(process.cwd());
  assert.equal(first.fingerprint, second.fingerprint);
  assert.equal(first.authority, "educational_documentation_only");
  assert.equal(first.runtimeIntegration, "not_connected");
});
