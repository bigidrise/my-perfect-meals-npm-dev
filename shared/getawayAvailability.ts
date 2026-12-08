export interface GetawayLocalizedMessage {
  key: string;
  params?: Record<string, string | number>;
}

export interface GetawayAvailability {
  status: "listings_found" | "no_matches_found" | "unavailable" | "location_required";
  summary: string;
  summaryMessage?: GetawayLocalizedMessage;
  preferences: { cuisine: string | null; diets: string[] };
  restaurants: Array<{
    name: string;
    address: string;
    menuStatus: "published" | "unverified";
    menuNote: string;
    menuMessage?: GetawayLocalizedMessage;
  }>;
}
