jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn() } }));
import axios from "axios";
import { VENUE_CATALOG } from "../data/venueCatalog";
import { findVenueByIdentity, findVenueByText, getVenuesPublicPayload } from "../services/locationContext/engine";
import { GETAWAY_EVIDENCE_INSTRUCTIONS, GETAWAY_MENU_NOTICE, qualifyGetawayAdvice } from "../../shared/getawayEvidence";

const originalEnvironment = process.env;
let discoverVenue: typeof import("../services/locationContext/venueDiscovery").discoverVenue;
let clearDiscoveryCache: () => void;
const get = axios.get as jest.Mock;
beforeAll(() => {
  // Only a child-test fixture; no real provider credentials or requests.
  process.env = { NODE_ENV: "production", GOOGLE_PLACES_API_KEY: "synthetic-no-network" };
  ({ discoverVenue, clearDiscoveryCache } = require("../services/locationContext/venueDiscovery"));
});
afterAll(() => { process.env = originalEnvironment; });
beforeEach(() => {
  process.env.NODE_ENV = "production";
  get.mockReset();
  clearDiscoveryCache();
});

test("the old generic airport keyword explains Heathrow becoming the first catalog airport", () => {
  expect(findVenueByText("I'm at Heathrow Airport. Where can I eat?")?.venue.id).toBe("dfw-airport");
  expect(findVenueByIdentity("I'm at Heathrow Airport. Where can I eat?")).toBeNull();
});

test.each(VENUE_CATALOG.filter(venue => venue.active).flatMap(venue =>
  [venue.name, ...venue.aliases].map(query => [query, venue.id])))(
  "curated identity %s retains its exact venue %s", (query, id) => {
    expect(findVenueByIdentity(query)?.venue.id).toBe(id);
  });

test.each([
  ["I'm at DFW Airport. Where can I eat?", "dfw-airport"],
  ["Where can I eat at LAX Airport terminal 2?", "lax-airport"],
  ["I'm at Carnival Cruise. What should I eat?", "carnival-cruise"],
  ["Chicago O’Hare Airport", "ord-airport"],
])("conversational venue search %s resolves only its named identity", (query, id) => {
  expect(findVenueByIdentity(query)?.venue.id).toBe(id);
});

test.each([
  "airport", "a resort", "terminal B", "cruise ship", "Disney World",
  "DFW or LAX", "Heathrow Airport", "Unknown Sunrise Resort",
  "Laxative Resort", "I left DFW and I'm at Heathrow Airport",
  "Hilton hotel near DFW Airport", "Marriott Cancun all-inclusive resort",
])("unknown, generic, conflicting or substring search %s cannot pick an unrelated catalog venue", query => {
  expect(findVenueByIdentity(query)).toBeNull();
});

function places(results: any[]) {
  get.mockImplementation(async (url: string) => url.includes("textsearch")
    ? { data: { status: "OK", results } }
    : { data: { status: "OK", result: { types: results[0]?.types || [] } } });
}
const place = (name: string, id = name, types = ["airport"], address = "London, UK") =>
  ({ name, place_id: id, types, formatted_address: address });

test.each([
  ["JFK", "jfk-airport"], ["LAX", "lax-airport"], ["DFW", "dfw-airport"],
])("Production airport discovery preserves %s and its catalog terminals", async (query, venueId) => {
  const result = await discoverVenue(query);
  expect(result).toMatchObject({ source: "catalog", found: true, venueId, type: "airport" });
  expect(result.zones.length).toBeGreaterThan(0);
  expect(get).not.toHaveBeenCalled();
});

test("Production can discover Ontario outside Quick Start without inventing terminals", async () => {
  places([place("Ontario International Airport", "ontario-fixture", ["airport"], "Ontario, CA, USA")]);
  const result = await discoverVenue("Ontario International Airport");
  expect(result).toMatchObject({
    source: "google", found: true, name: "Ontario International Airport",
    placeId: "ontario-fixture", type: "airport", zones: [],
  });
  expect(result.venueId).toBeUndefined();
  expect(get).toHaveBeenCalledTimes(2);
});

test("Heathrow uses existing external discovery without fabricated terminals or DFW", async () => {
  places([place("Heathrow Airport")]);
  const result = await discoverVenue("I'm at Heathrow Airport. Where can I eat?");
  expect(result).toMatchObject({ source: "google", found: true, name: "Heathrow Airport", zones: [] });
  expect(result.venueId).toBeUndefined();
  expect(get).toHaveBeenCalledTimes(2);
});

test.each([
  "I'm at Heathrow Airport in London, and I'm hungry. I don't know what restaurants are available or what I should eat. Can you help me find something that fits my nutrition goals?",
  "Heathrow Airport, London, United Kingdom",
  "Heathrow Airport, London, U.K.",
])("Heathrow lookup separates conversational help and equivalent country spelling: %s", async query => {
  places([place("Heathrow Airport")]);
  const result = await discoverVenue(query);
  expect(result).toMatchObject({ found: true, source: "google", name: "Heathrow Airport", zones: [] });
  expect(result.venueId).toBeUndefined();
  expect(get).toHaveBeenCalledTimes(2);
  const searchQuery = get.mock.calls[0][1].params.query;
  expect(searchQuery).not.toMatch(/hungry|nutrition goals|what restaurants/i);
});

test("London qualifier can be proven by existing details rather than guessed from Hounslow", async () => {
  get.mockResolvedValueOnce({ data: { status: "OK", results: [
    place("Heathrow Airport", "heathrow", ["airport"], "Hounslow TW6 1QG, UK"),
  ] } });
  get.mockResolvedValueOnce({ data: { status: "OK", result: {
    types: ["airport"],
    address_components: [
      { long_name: "Greater London", short_name: "Greater London" },
      { long_name: "United Kingdom", short_name: "GB" },
    ],
  } } });
  expect(await discoverVenue("Heathrow Airport, London, United Kingdom"))
    .toMatchObject({ found: true, placeId: "heathrow", zones: [] });
  expect(get).toHaveBeenCalledTimes(2);
  expect(get.mock.calls[1][1].params.fields).toBe("types,name,address_components");
});

test.each(["Paris, France", "Hounslow, UK"])(
  "a named Heathrow result cannot erase an unproven London qualifier: %s", async address => {
    places([place("Heathrow Airport", "heathrow", ["airport"], address)]);
    expect(await discoverVenue("Heathrow Airport, London, United Kingdom"))
      .toMatchObject({ found: false, zones: [] });
  });

test.each(["United States", "USA", "U.S.", "US"])("country constraint %s is retained, not filtered as the pronoun us", async country => {
  places([place("Sunrise Airport", "sunrise", ["airport"], "London, Canada")]);
  expect((await discoverVenue(`Sunrise Airport, London, ${country}`)).found).toBe(false);
});

test("country normalization does not turn conversational help us into a geographic constraint", async () => {
  expect(await discoverVenue("Can you help us at DFW Airport?"))
    .toMatchObject({ source: "catalog", venueId: "dfw-airport" });
  expect(get).not.toHaveBeenCalled();
});

test("full conversational wrapper does not block an exact curated venue", async () => {
  const result = await discoverVenue("I'm at DFW Airport, and I'm hungry. What can I eat that fits my nutrition goals?");
  expect(result).toMatchObject({ source: "catalog", venueId: "dfw-airport" });
  expect(get).not.toHaveBeenCalled();
});

test("same-name places missing a verified city stay ambiguous, not first-result defaults", async () => {
  places([place("Sunrise Airport", "one", ["airport"], "York, UK"),
    place("Sunrise Airport", "two", ["airport"], "Bath, UK")]);
  expect((await discoverVenue("Sunrise Airport, London, UK")).found).toBe(false);
  expect(get).toHaveBeenCalledTimes(1);
});

test("provider denial is retryable and is not cached as a missing venue", async () => {
  get.mockResolvedValueOnce({ data: { status: "REQUEST_DENIED", error_message: "PRIVATE_PROVIDER_DETAIL" } });
  expect(await discoverVenue("Heathrow Airport")).toMatchObject({
    found: false, uncertainty: expect.stringContaining("temporarily unavailable"),
  });
  places([place("Heathrow Airport")]);
  expect((await discoverVenue("Heathrow Airport")).found).toBe(true);
  expect(get).toHaveBeenCalledTimes(3);
});

test("discovery diagnostics keep static provider reasons and correlation, not queries or raw errors", async () => {
  const info = jest.spyOn(console, "info").mockImplementation(() => {});
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  try {
    get.mockResolvedValueOnce({ data: { status: "REQUEST_DENIED", error_message: "PRIVATE_PROVIDER_DETAIL" } });
    await discoverVenue("PRIVATE_MEMBER_QUERY", "11111111-1111-4111-8111-111111111111");
    get.mockRejectedValueOnce(new Error("PRIVATE_SECRET_IN_PROVIDER_URL"));
    await discoverVenue("PRIVATE_MEMBER_QUERY");
    const logs = [...info.mock.calls, ...warn.mock.calls].flat().join("\n");
    expect(logs).toContain("provider_status=REQUEST_DENIED");
    expect(logs).toContain("outcome=provider_unavailable");
    expect(logs).toContain("request_id=11111111-1111-4111-8111-111111111111");
    expect(logs).not.toContain("PRIVATE_");
  } finally { info.mockRestore(); warn.mockRestore(); }
});

test.each(["Unknown Sunrise Airport", "Unknown Sunrise Resort", "The Farmhouse Kitchen and Grill"])(
  "an unrelated provider result cannot silently satisfy %s", async query => {
    places([place("Dallas/Fort Worth International Airport", "dfw")]);
    expect(await discoverVenue(query)).toMatchObject({ source: "none", found: false, zones: [],
      uncertainty: expect.stringContaining("Add its city") });
    expect(get).toHaveBeenCalledTimes(1);
  });

test("ambiguous named restaurants need refinement rather than choosing the first result", async () => {
  places([
    place("The Farmhouse Kitchen and Grill", "one", ["restaurant"], "York, UK"),
    place("The Farmhouse Kitchen and Grill", "two", ["restaurant"], "Bath, UK"),
  ]);
  expect((await discoverVenue("The Farmhouse Kitchen and Grill")).found).toBe(false);
  const refined = await discoverVenue("The Farmhouse Kitchen and Grill Bath");
  expect(refined).toMatchObject({ found: true, placeId: "two", zones: [] });
});

test("a Google cruise terminal is not proof of an onboard cruise ship", async () => {
  places([place("Ocean Cruise Terminal", "port", ["cruise_terminal"])]);
  expect(await discoverVenue("Ocean Cruise Terminal")).toMatchObject({ found: true, type: "other", zones: [] });
});

test("generic queries do not ask a provider to choose a random location", async () => {
  expect((await discoverVenue("an airport")).found).toBe(false);
  expect(get).not.toHaveBeenCalled();
});

test("provider errors and zero results remain correctable uncertainty", async () => {
  get.mockRejectedValueOnce(new Error("synthetic provider failure"));
  expect((await discoverVenue("Unknown Sunrise Resort")).found).toBe(false);
  get.mockResolvedValueOnce({ data: { status: "ZERO_RESULTS", results: [] } });
  expect((await discoverVenue("Unknown Moon Resort")).found).toBe(false);
});

test("existing quick-start curated IDs retain their catalog areas", () => {
  const ids = ["disney-magic-kingdom", "disneyland-ca", "universal-studios-orlando",
    "lax-airport", "dfw-airport", "royal-caribbean-cruise", "six-flags-over-texas"];
  for (const id of ids) expect(getVenuesPublicPayload().find(venue => venue.id === id)?.zones.length).toBeGreaterThan(0);
});

test("Production never substitutes DFW for Heathrow or invents airport terminals", async () => {
  process.env.NODE_ENV = "production";
  places([place("Heathrow Airport")]);
  expect(await discoverVenue("Heathrow Airport")).toMatchObject({
    source: "google", name: "Heathrow Airport", zones: [],
  });
  places([place("Unknown Sunrise Airport")]);
  expect(await discoverVenue("Unknown Sunrise")).toMatchObject({ source: "google", zones: [] });
});

test.each(["Marriott Cancun", "The Farmhouse Kitchen and Grill", "Carnival Cruise Ship"])(
  "%s receives illustrative status, not self-certified menu or nutrition evidence", venue => {
    const result = qualifyGetawayAdvice({
      venue, verified: true, menuSource: "AI says verified", calories: 440,
      evidence: { menuStatus: "verified" },
      bestChoices: [{ name: "Grilled fish", where: "A plausible restaurant", why: "40g protein and 440 calories",
        verified: true, ingredients: ["guessed fish"], estimatedFatGrams: 12, macros: { protein: 40 } }],
      whyTheyFit: ["Protein: 40g"], coachNote: "Ask venue staff",
    });
    expect(result.evidence).toMatchObject({ menuStatus: "unverified", nutritionStatus: "unverified" });
    expect(result.evidence.notice).toContain("allergies or clinical requirements");
    expect(result.bestChoices[0]).toEqual({ name: "Grilled fish", where: "A plausible restaurant",
      why: "[nutrition unverified] and [nutrition unverified]", evidenceStatus: "illustrative" });
    expect(result).not.toHaveProperty("verified");
    expect(result).not.toHaveProperty("menuSource");
    expect(JSON.stringify(result)).not.toMatch(/440|40g|"estimatedFatGrams":|"ingredients":|"macros":/);
  });

test("the grounding prompt makes place identity distinct from menu proof without new model calls", () => {
  expect(GETAWAY_EVIDENCE_INSTRUCTIONS).toContain("identify locations only");
  expect(GETAWAY_EVIDENCE_INSTRUCTIONS).toContain("Do not invent calories");
  expect(GETAWAY_EVIDENCE_INSTRUCTIONS).toContain("do not claim allergy safety");
});

describe("Bilingual Getaway evidence protection", () => {
  test.each(["es", "es-MX", "es-ES"])(
    "localizes nutrition sanitization while preserving the protected disclosure for %s", language => {
      const result = qualifyGetawayAdvice({
        venue: "Los Angeles International Airport",
        bestChoices: [{
          name: "Pollo a la parrilla",
          why: "40 gramos de proteína y 440 calorías",
        }],
      }, language);

      expect(result.evidence.notice).toBe(
        "Ideas de comidas orientativas, no platos de un menú verificado. No se han verificado los restaurantes, los platos, los ingredientes, la preparación, la disponibilidad ni la información nutricional. Confírmalo con el personal del establecimiento, especialmente si tienes alergias o requisitos clínicos.",
      );
      expect(result.evidence.menuStatus).toBe("unverified");
      expect(result.evidence.nutritionStatus).toBe("unverified");
      expect(result.venue).toBe("Los Angeles International Airport");
      expect(result.bestChoices[0].name).toBe("Pollo a la parrilla");
      expect(result.bestChoices[0].why).toBe(
        "[información nutricional no verificada] y [información nutricional no verificada]"
      );
    }
  );

  test.each([
    "440 calorías",
    "40 gramos de proteína",
    "12,5 g de grasa",
    "300 mg de sodio",
    "Carbohidratos: 25 g",
    "Fibra: 8 gramos",
    "Calorías: 440",
    "40g protein",
    "440 calories",
  ])("removes unsupported nutrition claim: %s", claim => {
    const result = qualifyGetawayAdvice({
      coachNote: claim,
    }, "es");

    expect(result.coachNote).toBe(
      "[información nutricional no verificada]"
    );
  });

  test("English remains the default presentation language", () => {
    const result = qualifyGetawayAdvice({
      coachNote: "440 calories",
    });

    expect(result.coachNote).toBe("[nutrition unverified]");
    expect(result.evidence.notice).toContain(
      "allergies or clinical requirements"
    );
  });

  test("Spanish food descriptions and ordinary quantities remain intact", () => {
    const description = "Pregunta si ofrecen dos tacos de pollo.";
    const result = qualifyGetawayAdvice({
      coachNote: description,
    }, "es");

    expect(result.coachNote).toBe(description);
  });
});


describe("Getaway structured localization preservation", () => {
  const fixture = () => ({
    availability: {
      status: "listings_found",
      summary: "Possible dining listings.",
      summaryMessage: {
        key: "getawayAvailability.listingsFound",
        params: { location: "LAX Terminal 6" },
      },
      preferences: {
        cuisine: "american",
        diets: ["low_carb"],
      },
      restaurants: [{
        name: "Fixture Dining",
        address: "LAX Terminal 6",
        menuStatus: "published",
        menuNote: "Published candidates require confirmation.",
        menuMessage: {
          key: "getawayAvailability.menuCandidates",
          params: { items: "Lentils" },
        },
      }],
    },
  });

  test.each(["en", "es"])(
    "preserves structured localization through repeated qualification in %s",
    language => {
      const input = fixture();
      const before = JSON.stringify(input);
      const first = qualifyGetawayAdvice(input, language);
      const second = qualifyGetawayAdvice(
        JSON.parse(JSON.stringify(first)), language
      );

      for (const result of [first, second]) {
        expect(result.availability?.summaryMessage)
          .toEqual(input.availability.summaryMessage);
        expect(result.availability?.restaurants[0].menuMessage)
          .toEqual(input.availability.restaurants[0].menuMessage);
        expect(result.evidence.menuStatus).toBe("unverified");
        expect(result.evidence.nutritionStatus).toBe("unverified");
      }

      expect(JSON.stringify(input)).toBe(before);
    }
  );

  test("rejects unknown translation identifiers", () => {
    const input = fixture();
    input.availability.summaryMessage.key = "unknown.summary";
    input.availability.restaurants[0].menuMessage.key = "unknown.menu";

    const result = qualifyGetawayAdvice(input);

    expect(result.availability?.summaryMessage).toBeUndefined();
    expect(result.availability?.restaurants[0].menuMessage).toBeUndefined();
  });

  test("rejects identifiers used in the wrong message context", () => {
    const input = fixture();
    input.availability.summaryMessage.key =
      "getawayAvailability.menuUnverified";
    input.availability.restaurants[0].menuMessage.key =
      "getawayAvailability.locationRequired";

    const result = qualifyGetawayAdvice(input);

    expect(result.availability?.summaryMessage).toBeUndefined();
    expect(result.availability?.restaurants[0].menuMessage).toBeUndefined();
  });

  test("rejects invalid required interpolation parameters", () => {
    const input = fixture();
    input.availability.summaryMessage.params.location = "   ";
    input.availability.restaurants[0].menuMessage.params.items = "";

    const result = qualifyGetawayAdvice(input);

    expect(result.availability?.summaryMessage).toBeUndefined();
    expect(result.availability?.restaurants[0].menuMessage).toBeUndefined();
  });

  test("discards unexpected parameters and sanitizes nutrition claims", () => {
    const input = fixture();
    Object.assign(input.availability.summaryMessage.params, {
      verified: true,
      unexpected: "discard me",
    });
    input.availability.restaurants[0].menuMessage.params.items =
      "Lentils, 40g protein";

    const result = qualifyGetawayAdvice(input, "es");

    expect(result.availability?.summaryMessage).toEqual({
      key: "getawayAvailability.listingsFound",
      params: { location: "LAX Terminal 6" },
    });
    expect(result.availability?.restaurants[0].menuMessage).toEqual({
      key: "getawayAvailability.menuCandidates",
      params: {
        items: "Lentils, [información nutricional no verificada]",
      },
    });
    expect(result.evidence.nutritionStatus).toBe("unverified");
  });

  test("legacy availability remains compatible without structured messages", () => {
    const input = fixture();
    const legacy = {
      availability: {
        ...input.availability,
        summaryMessage: undefined,
        restaurants: input.availability.restaurants.map(item => ({
          ...item,
          menuMessage: undefined,
        })),
      },
    };

    const result = qualifyGetawayAdvice(legacy, "es");

    expect(result.availability?.summary).toBe(legacy.availability.summary);
    expect(result.availability?.preferences).toEqual(legacy.availability.preferences);
    expect(result.availability?.restaurants[0].menuNote)
      .toBe(legacy.availability.restaurants[0].menuNote);
    expect(result.availability?.summaryMessage).toBeUndefined();
    expect(result.availability?.restaurants[0].menuMessage).toBeUndefined();
  });
});


describe("Getaway localization status consistency", () => {
  test.each([
    ["location_required", "locationRequired"],
    ["unavailable", "listingsUnavailable"],
    ["unavailable", "searchUnavailable"],
    ["no_matches_found", "noMatches"],
    ["no_matches_found", "noMatchesWithAlternatives"],
    ["listings_found", "listingsFound"],
  ])("preserves valid summary status %s with %s", (status, suffix) => {
    const message = {
      key: `getawayAvailability.${suffix}`,
      ...(suffix === "locationRequired"
        ? {}
        : { params: { location: "LAX Terminal 6" } }),
    };

    const result = qualifyGetawayAdvice({
      availability: {
        status,
        summary: "Fixture summary",
        summaryMessage: message,
        restaurants: [],
      },
    });

    expect(result.availability?.status).toBe(status);
    expect(result.availability?.summaryMessage).toEqual(message);
  });

  test.each([
    ["unverified", "menuUnverified"],
    ["unverified", "menuOutdated"],
    ["published", "menuCandidates"],
    ["published", "menuNoConfirmedItems"],
  ])("preserves valid menu status %s with %s", (menuStatus, suffix) => {
    const message = {
      key: `getawayAvailability.${suffix}`,
      ...(suffix === "menuCandidates"
        ? { params: { items: "Lentils" } }
        : {}),
    };

    const result = qualifyGetawayAdvice({
      availability: {
        status: "listings_found",
        summary: "Fixture summary",
        restaurants: [{
          name: "Fixture Dining",
          menuStatus,
          menuMessage: message,
        }],
      },
    });

    expect(result.availability?.restaurants[0].menuStatus)
      .toBe(menuStatus);
    expect(result.availability?.restaurants[0].menuMessage)
      .toEqual(message);
    expect(result.evidence.menuStatus).toBe("unverified");
  });

  test.each([
    ["unavailable", "listingsFound"],
    ["location_required", "listingsFound"],
    ["listings_found", "noMatches"],
    ["no_matches_found", "searchUnavailable"],
  ])("rejects contradictory summary status %s with %s", (status, suffix) => {
    const result = qualifyGetawayAdvice({
      availability: {
        status,
        summary: "Fixture summary",
        summaryMessage: {
          key: `getawayAvailability.${suffix}`,
          params: { location: "LAX Terminal 6" },
        },
      },
    });

    expect(result.availability?.status).toBe(status);
    expect(result.availability?.summaryMessage).toBeUndefined();
  });

  test.each([
    ["unverified", "menuCandidates"],
    ["unverified", "menuNoConfirmedItems"],
    ["published", "menuUnverified"],
    ["published", "menuOutdated"],
  ])("rejects contradictory menu status %s with %s", (menuStatus, suffix) => {
    const result = qualifyGetawayAdvice({
      availability: {
        status: "listings_found",
        summary: "Fixture summary",
        restaurants: [{
          name: "Fixture Dining",
          menuStatus,
          menuMessage: {
            key: `getawayAvailability.${suffix}`,
            params: { items: "Lentils" },
          },
        }],
      },
    });

    expect(result.availability?.restaurants[0].menuStatus)
      .toBe(menuStatus);
    expect(result.availability?.restaurants[0].menuMessage)
      .toBeUndefined();
  });
});
