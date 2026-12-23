import { shoppingSourceCopy } from "../shoppingSourceCopy";
import { foodWorkflowSpanish } from "../../i18n/foodWorkflowCopy";

test.each(["en", "es"])("owned shopping notices and tips use %s without changing product evidence", language => {
  const t = (key: string) => language === "es" ? foodWorkflowSpanish[key] ?? key : key;
  const notice = "No identifiable product with a supported shopping action was found. Your ingredient and saved choice are unchanged.";
  expect(shoppingSourceCopy(notice, "black pepper", t)).toBe(t(notice));
  const tip = shoppingSourceCopy("For black pepper, compare ingredient lists and nutrition using the same serving size. Check the current allergen statement.", "black pepper", t);
  expect(tip).toBe(t("Compare ingredient lists and nutrition using the same serving size. Check the current allergen statement."));
  const evidence = "Synthetic Brand Black Pepper — 30 g; sodium 1 mg";
  expect(shoppingSourceCopy(evidence, "black pepper", t)).toBe(evidence);
});

test.each([
  [
    "No additional product options were found.",
    "No se encontraron opciones de productos adicionales.",
  ],
  [
    "No additional product options were found. Your ingredient and saved choice are unchanged.",
    "No se encontraron opciones de productos adicionales. Tu ingrediente y tu selección guardada no han cambiado.",
  ],
])("refresh notices have explicit English and Spanish copy: %s", (english, spanish) => {
  expect(shoppingSourceCopy(english, "black pepper", key => key)).toBe(english);
  expect(foodWorkflowSpanish[english]).toBe(spanish);
  expect(shoppingSourceCopy(
    english,
    "black pepper",
    key => foodWorkflowSpanish[key] ?? key,
  )).toBe(spanish);
});
