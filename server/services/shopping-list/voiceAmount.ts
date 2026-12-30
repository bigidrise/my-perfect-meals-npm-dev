import { storedShoppingAmount } from "@shared/shoppingAmount";

/*
 * A voice amount is kept only when the shopper actually said it. "An apple" and
 * "three apples" are counts; "chicken breast" or "some olive oil" are not, and
 * no weight or unit is ever supplied for them. English and Spanish number words
 * are recognised; anything else goes to review rather than being guessed.
 */
const COUNT_WORD = /\d|[½⅓⅔¼¾⅛]|(?<![\p{L}])(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|hundred|dozen|half|quarter|single|pair|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|veinte|treinta|cuarenta|cincuenta|cien|docena|medio|media|cuarto|par)(?![\p{L}])/u;
const VAGUE = /(?<![\p{L}])(some|few|little|bit|couple|several|lots?|unos|unas|algo|poco|poquito|varios|varias|or|to|o)(?![\p{L}])/u;
const MEASURES: Array<[RegExp, RegExp]> = [
  [/^(lbs?|pounds?|libras?)$/, /pound|\blbs?\b|\d\s*lbs?\b|libra/],
  [/^(oz|ounces?|onzas?|fl oz|fluid ounces?)$/, /ounce|\boz\b|\d\s*oz\b|onza/],
  [/^(g|grams?|gramos?)$/, /\bgrams?\b|\d\s*g\b|\bg\b|gramo/],
  [/^(kg|kilos?|kilograms?|kilogramos?)$/, /kilo|\bkg\b|\d\s*kg\b/],
  [/^(ml|milliliters?|mililitros?)$/, /millilit|mililit|\bml\b|\d\s*ml\b/],
  [/^(l|liters?|litres?|litros?)$/, /liter|litre|litro|\bl\b|\d\s*l\b/],
  [/^(cups?|tazas?)$/, /cup|taza/],
  [/^(tbsps?|tablespoons?|cucharadas?)$/, /tablespoon|tbsp|cucharada/],
  [/^(tsps?|teaspoons?|cucharaditas?)$/, /teaspoon|tsp|cucharadita/],
];
const spoken = (value: unknown) => String(value ?? "").toLowerCase().replace(/\s+/g, " ").trim();

export function voiceShoppingItem(item: any, transcript: string) {
  const heard = spoken(transcript);
  const words = spoken(item?.quantityText);
  const unit = String(item?.unit || "").trim();
  const measure = MEASURES.find(([name]) => name.test(unit.toLowerCase()));
  const amount = typeof item?.quantity === "number" || typeof item?.quantity === "string"
    ? storedShoppingAmount(item.quantity) : null;
  const said = Boolean(words) && heard.includes(words) && COUNT_WORD.test(words) && !VAGUE.test(words) &&
    (!measure || measure[1].test(heard));
  const name = String(item?.name || "").trim();
  if (amount !== null && said) return { name, unit, quantity: amount };
  // Keep the shopper's own words; a unit nobody said is not carried along.
  return {
    name, unit: measure && !measure[1].test(heard) ? "" : unit, quantity: 0,
    quantityReview: words && heard.includes(words) ? words.slice(0, 120) : "",
  };
}
