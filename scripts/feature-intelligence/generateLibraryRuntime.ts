import fs from "node:fs";
import path from "node:path";
import { extractLibraryKnowledge } from "./libraryKnowledge";
import { LIBRARY_RUNTIME_SECTIONS, LIBRARY_RUNTIME_INSTRUCTIONS } from "./libraryRuntimePolicy";
import { chefMemberText } from "../../client/src/lib/chefMemberBranding";

const root = process.cwd();
const library = extractLibraryKnowledge(root);

if (library.unresolved.length || library.pendingDynamicCollections.length) {
  throw new Error("App Library extraction incomplete. Runtime generation refused.");
}

const snapshot = {
  schemaVersion: 1,
  authority: "educational_documentation_only",
  fingerprint: library.fingerprint,
  instructions: LIBRARY_RUNTIME_INSTRUCTIONS,
  topics: library.topics.flatMap(topic => {
    const allowed = LIBRARY_RUNTIME_SECTIONS[topic.id];
    if (!allowed) return [];
    const sections = topic.sections.filter(section =>
      section.heading !== null && allowed.includes(section.heading)
    );
    if (sections.length !== allowed.length) {
      throw new Error(`Educational section mismatch: ${topic.id}`);
    }
    return [{
      id: topic.id,
      title: chefMemberText(topic.title),
      sections: sections.map(section => ({
        heading: section.heading ? chefMemberText(section.heading) : null,
        text: section.text ? chefMemberText(section.text) : null,
        list: section.list.map(chefMemberText),
      })),
    }];
  }),
};

const directory = path.join(root, "generated-artifacts/chef-runtime");
fs.mkdirSync(directory, { recursive: true, mode: 0o700 });

const target = path.join(directory, "libraryKnowledge.generated.ts");
const temporary = target + ".tmp";

if (fs.lstatSync(directory).isSymbolicLink() ||
    fs.lstatSync(path.dirname(directory)).isSymbolicLink() ||
    fs.existsSync(temporary)) {
  throw new Error("Unsafe runtime artifact output path.");
}

fs.writeFileSync(
  temporary,
  "// Generated educational documentation. Never grants feature permissions.\n" +
  "export const libraryKnowledge = " +
  JSON.stringify(snapshot, null, 2) + ";\n",
  { mode: 0o600, flag: "wx" }
);

fs.renameSync(temporary, target);
console.log(`Generated server knowledge: ${snapshot.topics.length} topics.`);
