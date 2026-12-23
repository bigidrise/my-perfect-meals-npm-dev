import type { ProductEvidenceAdapter, SourceProductRecord } from "./productEvidenceAdapters";
import { canonicalGtin } from "./productEvidenceAdapters";
import { getRegionalProductMarket } from "../../../shared/regionalConfig";
import { catalogProviderFetch, CatalogProviderError } from "./catalogProviderFetch";
import { catalogFoodCategory, exactCatalogCategoryTag } from "../../../shared/catalogFoodCategories";
import {
  lookupOpenFoodFactsByBarcode,
  normalizeOffIdentityText,
  offFactsFromExactLookup,
  offIdentityMatches,
} from "./openFoodFactsLookup";

interface OffSearchHit {
  code?: string;
  product_name?: string;
  product_name_en?: string;
  brands?: string[] | string;
  countries_tags?: string[];
  categories_tags?: string[];
  countries?: string[];
  categories?: string[];
  quantity?: string;
}

/**
 * Bounded Development fallback when USDA search is unavailable. Search hits
 * provide identity leads only; read() must fetch the exact barcode record.
 */
export function createOpenFoodFactsSearchAdapter(
  fetcher: typeof fetch = catalogProviderFetch,
  pagesPerCategory = 1,
  maxReferencesPerPage = 25,
  country: unknown = "US",
): ProductEvidenceAdapter {
  const market = getRegionalProductMarket(country);
  if (!market) throw new Error("Unsupported product catalog market.");
  const leads = new Map<string, SourceProductRecord>();
  return {
    source: "open_food_facts",
    async search(intent, cursor, limit) {
      const [passText, categoryText] = cursor?.split(":") ?? ["1", "0"];
      const pass = Number(passText);
      const index = Number(categoryText);
      if (!Number.isInteger(pass) || pass < 1 || pass > pagesPerCategory ||
          !Number.isInteger(index) || index < 0 || index >= intent.searchCategories.length) {
        throw new Error("Invalid OFF search cursor.");
      }
      const category = intent.searchCategories[index].category.trim().slice(0, 80);
      if (!category) throw new Error("Product category is required.");
      const url = new URL("https://search.openfoodfacts.org/search");
      // The exact record still verifies market; this avoids exhausting the
      // bounded search on products outside the requested catalog market.
      const escaped = category.replace(/[+\-!(){}\[\]^"~*?:\\/|&]/g, " ");
      url.searchParams.set("q", `(${escaped}) AND countries:"${market.offCountryTag}"`);
      url.searchParams.set("page_size", "25");
      url.searchParams.set("page", String(pass));
      url.searchParams.set("fields", "code,product_name,product_name_en,brands,countries,countries_tags,categories,categories_tags,quantity");
      const response = await fetcher(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "MyPerfectMeals/1.0 (https://myperfectmeals.com)",
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`OFF search unavailable (${response.status})`);
      const payload = await response.json() as { hits?: OffSearchHit[] };
      if (!Array.isArray(payload.hits)) throw new Error("OFF search response is invalid.");
      const terms = category.toLowerCase().normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]+/g) ?? [];
      const retrievedAt = new Date().toISOString();
      const references: { source: "open_food_facts"; sourceRecordId: string }[] = [];
      for (const hit of payload.hits) {
        if (references.length >= Math.min(limit, maxReferencesPerPage, 25)) break;
        const code = hit.code?.trim() ?? "";
        const name = (hit.product_name_en || hit.product_name || "").trim();
        const brands = Array.isArray(hit.brands) ? hit.brands : (hit.brands || "").split(",");
        // Search-a-licious brands are taxonomy tags, not label strings.
        // Remove only their namespace; do not fuzzy-match different brands.
        const brand = brands[0]?.trim().replace(/^[a-z]{2}:/i, "") ?? "";
        // Search-a-licious returns countries/categories; legacy search fixtures
        // and older endpoints use *_tags. Exact-record reads still verify market.
        const countries = hit.countries_tags ?? hit.countries ?? [];
        const categories = hit.categories_tags ?? hit.categories ?? [];
        const productAndCategories = normalizeOffIdentityText([
          name, ...categories,
        ].join(" "));
        const categoryTags = categories.join(" ").toLowerCase();
        const brandText = normalizeOffIdentityText(brands.join(" "));
        const foodCategory = catalogFoodCategory(category);
        const exactCategory = foodCategory && category === foodCategory.search &&
          exactCatalogCategoryTag(foodCategory, categories.join(", "));
        if (!canonicalGtin(code) || !name ||
            !countries.includes(market.offCountryTag) ||
            (!exactCategory && !terms.every((term) => productAndCategories.includes(term) ||
              (terms.length > 1 && brandText.includes(term))))) continue;
        if (intent.purpose === "drink" &&
            /en:(?:chocolates|candies|confectioneries|ice-creams)\b/.test(categoryTags) &&
            !/en:(?:beverages|milks|plant-based-milks)\b/.test(categoryTags)) continue;
        const record: SourceProductRecord = {
          source: "open_food_facts", sourceRecordId: code,
          observedAt: null, retrievedAt, market: market.name,
          name, brand, barcode: code,
          packageSize: hit.quantity?.trim() || undefined,
          variant: [name, hit.quantity].filter(Boolean).join(" · "),
          // The exact barcode read below re-checks this assertion.
          exactVariantMatch: true, facts: [],
          research: [{ source: "open_food_facts", result: "matched", phase: "search" }],
        };
        if (leads.has(code)) continue;
        leads.set(code, record);
        references.push({ source: "open_food_facts", sourceRecordId: code });
      }
      return {
        references,
        // Visit all requested categories before a deeper page of any one.
        nextCursor: index + 1 < intent.searchCategories.length ? `${pass}:${index + 1}`
          : pass < pagesPerCategory ? `${pass + 1}:0` : null,
      };
    },
    async read(reference) {
      const lead = leads.get(reference.sourceRecordId);
      if (!lead || reference.source !== "open_food_facts") throw new Error("OFF lead not in search snapshot.");
      const lookup = await lookupOpenFoodFactsByBarcode(lead.barcode!, fetcher);
      if (lookup.status === "unavailable") throw new CatalogProviderError(lookup.failureKind ?? "unavailable", lookup.httpStatus);
      if (lookup.status === "not_found") throw new CatalogProviderError("not_found");
      // A missing search-index brand may be supplied by the exact barcode
      // record, but a contradictory search brand is never overwritten.
      const exactBrand = lookup.product?.brands?.split(",")[0]?.trim() ?? "";
      if (!exactBrand || !offIdentityMatches(lookup, { ...lead, brand: lead.brand || exactBrand }) || !lookup.product || !lookup.barcode) {
        throw new CatalogProviderError("identity_mismatch");
      }
      const retrievedAt = new Date().toISOString();
      // In primary-OFF mode these are source facts, not USDA supplements.
      const facts = offFactsFromExactLookup(lookup, retrievedAt, country).map(
        ({ supplementalProvenance: _supplemental, ...fact }) => fact,
      );
      return {
        ...lead, retrievedAt,
        name: lookup.product.product_name_en || lookup.product.product_name || lead.name,
        brand: exactBrand,
        identityObservedAt: retrievedAt,
        sourceVersion: Number.isFinite(lookup.product.last_modified_t)
          ? String(lookup.product.last_modified_t) : undefined,
        servingDescription: lookup.product.serving_size,
        category: lookup.product.categories_tags?.join(", "),
        facts,
        research: [
          ...(lead.research ?? []),
          { source: "open_food_facts" as const, result: "matched" as const, phase: "barcode_lookup" as const },
        ],
      };
    },
  };
}