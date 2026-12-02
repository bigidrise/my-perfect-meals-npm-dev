import { libraryKnowledge } from "../../../generated-artifacts/chef-runtime/libraryKnowledge.generated";

export function getLibraryEducation() {
  return {
    authority: "supplementary_education_only",
    instructions: libraryKnowledge.instructions,
    topics: libraryKnowledge.topics,
  };
}
