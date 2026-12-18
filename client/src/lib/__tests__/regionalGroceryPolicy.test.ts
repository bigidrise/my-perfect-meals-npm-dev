import {
  getGroceryRetailers,
  GROCERY_RETAILERS,
} from "@/lib/groceryRetailers";
import { usesUsRetailEstimates } from "@/lib/retailIntelligence";

describe("Regional grocery retailer policy", () => {
  test("preserves existing US retailers", () => {
    expect(getGroceryRetailers("US")).toEqual(GROCERY_RETAILERS);
    expect(getGroceryRetailers()).toEqual(GROCERY_RETAILERS);
    expect(getGroceryRetailers(" us ")).toEqual(GROCERY_RETAILERS);
  });

  test.each(["IN", "CA", "UK", "GB", "AU", "NZ", "XX", ""])(
    "never inherits US retailers for market %s",
    country => {
      const usIds = GROCERY_RETAILERS.map(retailer => retailer.id);
      expect(
        getGroceryRetailers(country).some(retailer =>
          usIds.includes(retailer.id))
      ).toBe(false);
    }
  );

  test("rejects invalid explicit markets", () => {
    expect(getGroceryRetailers(null)).toEqual([]);
    expect(getGroceryRetailers(123)).toEqual([]);
  });
});

describe("Regional retail quantity policy", () => {
  test.each(["US", "us", " US "])(
    "preserves customary US retail estimates for %s",
    country => {
      expect(usesUsRetailEstimates(country, "imperial")).toBe(true);
    }
  );

  test.each(["US", "IN", "CA", "UK", "GB", "AU", "NZ", "XX"])(
    "never uses US packaging estimates with metric units in %s",
    country => {
      expect(usesUsRetailEstimates(country, "metric")).toBe(false);
    }
  );

  test.each(["IN", "CA", "UK", "GB", "AU", "NZ", "XX", ""])(
    "imperial preference does not imply a US retail market: %s",
    country => {
      expect(usesUsRetailEstimates(country, "imperial")).toBe(false);
    }
  );

  test("rejects invalid market and measurement values", () => {
    expect(usesUsRetailEstimates(null, "imperial")).toBe(false);
    expect(usesUsRetailEstimates("US", "unknown")).toBe(false);
  });
});


describe("BigBasket India integration", () => {
  const retailer = getGroceryRetailers("IN")[0];

  test("registers BigBasket for India", () => {
    expect(retailer.id).toBe("bigbasket");
    expect(retailer.name).toBe("BigBasket");
  });

  test("builds verified multiword search URLs", () => {
    expect(retailer.buildItemUrl("basmati rice")).toBe(
      "https://www.bigbasket.com/ps/?q=basmati%20rice"
    );
  });

  test("preserves selected branded product identity", () => {
    expect(retailer.buildItemUrl("Amul Paneer", {
      preserveProductIdentity: true,
    })).toBe("https://www.bigbasket.com/ps/?q=Amul%20Paneer");
  });

  test("encodes reserved URL characters", () => {
    expect(retailer.buildItemUrl("Rice & Lentils", {
      preserveProductIdentity: true,
    })).toBe("https://www.bigbasket.com/ps/?q=Rice%20%26%20Lentils");
  });

  test("uses retailer homepage for empty searches", () => {
    expect(retailer.buildItemUrl("")).toBe(
      "https://www.bigbasket.com/"
    );
  });

  test("does not expose BigBasket in other markets", () => {
    for (const country of ["US", "CA", "UK", "AU", "NZ", "XX"]) {
      expect(getGroceryRetailers(country).some(
        entry => entry.id === "bigbasket"
      )).toBe(false);
    }
  });
});
