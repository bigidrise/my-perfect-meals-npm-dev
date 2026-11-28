import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { digest, staticText } from "./discovery";
import { HYDRATION_HUB_TITLE, HYDRATION_HUB_DESCRIPTION, HYDRATION_HUB_ABOUT_SECTIONS } from "../../client/src/lib/hydrationHubContent";
import { getNutritionPriorityEducationEntries } from "../../shared/nutritionPriorityEducation";


function property(node: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  return node.properties.find(
    (p): p is ts.PropertyAssignment =>
      ts.isPropertyAssignment(p) &&
      (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
      p.name.text === name
  )?.initializer;
}

export function extractLibraryKnowledge(root: string) {
  const file = "client/src/pages/Learn.tsx";
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(path.join(root, file), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );

  const topics: Array<{
    id: string;
    title: string;
    subtitle: string | null;
    sections: Array<{
      heading: string | null;
      text: string | null;
      list: string[];
    }>;
    source: { file: string; line: number };
    audience?: "adult";
    citations?: Array<{ title: string; url: string }>;

  }> = [];

  const unresolved: string[] = [];
  const collections: string[] = [];
  const ids = new Set<string>();

  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;

    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) ||
          !declaration.name.text.startsWith("SECTION_")) continue;

      const collection = declaration.name.text;
      collections.push(collection);

      if (!declaration.initializer ||
          !ts.isArrayLiteralExpression(declaration.initializer)) {
        unresolved.push(collection);
        continue;
      }

      for (const item of declaration.initializer.elements) {
        if (!ts.isObjectLiteralExpression(item)) {
          unresolved.push(`${collection}: dynamic topic`);
          continue;
        }

        const id = staticText(property(item, "id"));
        const title = staticText(property(item, "title"));
        const content = property(item, "content");

        if (!id || !title || !content ||
            !ts.isObjectLiteralExpression(content)) {
          unresolved.push(`${collection}: ${id ?? "unknown topic"}`);
          continue;
        }

        if (ids.has(id)) throw new Error(`Duplicate library topic: ${id}`);
        ids.add(id);

        const sections = property(content, "sections");

        if (!sections || !ts.isArrayLiteralExpression(sections)) {
          unresolved.push(`${id}: dynamic sections`);
          continue;
        }

        const extracted: typeof topics[number]["sections"] = [];

        for (const section of sections.elements) {
          if (!ts.isObjectLiteralExpression(section)) {
            unresolved.push(`${id}: dynamic section`);
            continue;
          }

          const heading = staticText(property(section, "heading"));
          const textNode = property(section, "text");
          const text = staticText(textNode);
          const listNode = property(section, "list");
          const list: string[] = [];

          if (!heading || (textNode && text === null))
            unresolved.push(`${id}: unresolved section text`);

          if (listNode) {
            if (ts.isArrayLiteralExpression(listNode)) {
              for (const entry of listNode.elements) {
                const value = staticText(entry);
                if (value === null)
                  unresolved.push(`${id}: dynamic list entry`);
                else list.push(value);
              }
            } else {
              unresolved.push(`${id}: dynamic list`);
            }
          }

          extracted.push({ heading, text, list });
        }

        topics.push({
          id,
          title,
          subtitle: staticText(property(item, "subtitle")),
          sections: extracted,
          source: {
            file,
            line: source.getLineAndCharacterOfPosition(item.getStart(source)).line + 1
          }
        });
      }
    }
  }

  const hydrationGap = "SECTION_HEALTH_SAFETY: hydration";
  if (unresolved.includes(hydrationGap)) {
    topics.push({
      id: "hydration",
      title: HYDRATION_HUB_TITLE,
      subtitle: HYDRATION_HUB_DESCRIPTION,
      sections: HYDRATION_HUB_ABOUT_SECTIONS.map(section => ({
        heading: section.heading,
        text: "text" in section ? section.text : null,
        list: "list" in section ? [...section.list] : [],
      })),
      source: { file: "client/src/lib/hydrationHubContent.ts", line: 1 },
    });
    unresolved.splice(unresolved.indexOf(hydrationGap), 1);
  }

  for (const entry of getNutritionPriorityEducationEntries("adult")) {
    topics.push({
      id: `nutrition-priority-${entry.id}`,
      title: entry.label,
      subtitle: entry.shortSummary,
      audience: "adult",
      citations: entry.citations,
      sections: [
        { heading: "What is it?", text: entry.whatItIs, list: [] },
        { heading: "Why might someone choose this?", text: entry.whyChooseIt, list: [] },
        { heading: "What can it generally help support?", text: entry.generallySupports, list: [] },
        { heading: "What My Perfect Meals does", text: entry.whatMpmDoes, list: [] },
        { heading: "Food examples", text: null, list: entry.foodExamples },
        { heading: "Important limitations", text: null, list: entry.limitations },
      ],
      source: { file: "shared/nutritionPriorityEducation.ts", line: 98 },
    });
  }

  collections.push("nutrition-priorities");
  if (new Set(topics.map(topic => topic.id)).size !== topics.length)
    throw new Error("Duplicate App Library topic IDs");

  return {
    schemaVersion: 1,
    authority: "educational_documentation_only",
    runtimeIntegration: "not_connected",
    fingerprint: digest(topics.map(({ source, ...topic }) => topic)),
    collections,
    topics,
    unresolved,
    pendingDynamicCollections: []
  };
}
