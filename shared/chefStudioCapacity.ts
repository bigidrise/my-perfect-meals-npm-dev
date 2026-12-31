export type ChefStudioLevel = "basic" | "signature";

export const CHEF_STUDIO_CAPACITY = {
  basic: {
    publishedEntries: 30,
    collections: 3,
    bulkImport: false,
    enhancedBranding: false,
  },
  signature: {
    publishedEntries: 300,
    collections: 30,
    bulkImport: true,
    enhancedBranding: true,
  },
} as const;

export function resolveChefStudioLevel(
  value: unknown
): ChefStudioLevel {
  return value === "signature" ? "signature" : "basic";
}

export function getChefStudioCapacity(
  value: unknown
) {
  return CHEF_STUDIO_CAPACITY[resolveChefStudioLevel(value)];
}

// Promotional capacity during an authorized active contest.
// Separate from a creator's permanent studio level.
export const CHEF_STUDIO_CONTEST_CAPACITY = {
  publishedEntries: 100,
  collections: 10,
  bulkImport: true,
  enhancedBranding: true,
} as const;
