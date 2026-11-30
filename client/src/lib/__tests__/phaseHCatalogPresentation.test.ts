import { formatCatalogProductName, genericShoppingActionName } from "@/lib/shoppingCatalogPresentation";
test("generic shopping punctuation is cleaned only under explicit category authority", () => {
  expect(genericShoppingActionName(" black pepper. ", true)).toBe("black pepper");
  expect(genericShoppingActionName("mantequilla de cacahuate!", true)).toBe("mantequilla de cacahuate");
  expect(genericShoppingActionName("Original Juice Co.", false)).toBe("Original Juice Co.");
});

test("capitalizes all-caps product titles without uppercasing apostrophe suffixes", () => {
  expect(formatCatalogProductName("MOM'S ORIGINAL SAUCE")).toBe("Mom's Original Sauce");
  expect(formatCatalogProductName("RAO'S HOMESTYLE")).toBe("Rao's Homestyle");
});

test("leaves mixed-case product identities unchanged", () => {
  expect(formatCatalogProductName("Mom's original sauce")).toBe("Mom's original sauce");
});
