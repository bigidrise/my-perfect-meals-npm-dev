import { z } from "zod";

// Culinary interpretation only. This is never evidence of food safety,
// nutrition compliance, or permission to override an explicit restriction.
export const FoodMeaningV1Schema = z.object({
  version: z.literal(1),
  originalText: z.string().trim().min(1).max(300),
  concept: z.object({
    kind: z.enum(["prepared_dish", "ingredient_led", "beverage", "dessert"]),
    canonicalName: z.string().trim().min(1).max(300),
    source: z.enum(["user_text", "semantic_inference"]),
  }).strict(),
  cuisine: z.object({
    value: z.string().trim().min(1).max(80),
    source: z.enum(["user_text", "user_selection", "semantic_inference"]),
  }).strict().nullable(),
  components: z.array(z.object({
    name: z.string().trim().min(1),
    role: z.enum(["defining", "adaptable"]),
    source: z.literal("dish_adaptation"),
  }).strict()).max(30),
  uncertainty: z.enum(["resolved", "needs_clarification"]),
}).strict();

export type FoodMeaningV1 = z.infer<typeof FoodMeaningV1Schema>;

/**
 * Literal ingredient identities, not safety permission or inferred recipes.
 * Keep the named species attached to the processed-food form. A format word
 * such as "bacon" alone does not establish a meat source.
 */
export function resolveExplicitProteinFoodMeanings(text: string): Array<{
  start: number;
  end: number;
  proteinSource: string;
  meaning: FoodMeaningV1;
}> {
  // Do not join separate lines/items or arbitrarily long whitespace into an
  // ingredient identity. Unknown formatting stays unresolved and fail-closed.
  // Only these words may sit between the species and the product. "Turkey and
  // pork sausage" keeps "pork sausage" visible because "and" is not one of them.
  const pattern = /\b(turkey|beef|chicken|duck|lamb|bison|venison|pork)(?:[ \t]{1,8}|-)(?:(?:italian|breakfast|smoked|apple|ground|spicy|sweet|mild|breast)[ \t]{1,8}){0,2}(bacon|sausages?|ham|salami|pepperoni|chorizo|hot[ -]dogs?|bologna|bratwurst|mortadella|(?:(?:short|back|spare)[ \t]{1,8})?ribs)\b/gi;
  const spanishSources: Record<string, string> = {
    pavo: "turkey",
    pollo: "chicken",
    res: "beef",
    vacuno: "beef",
    ternera: "veal",
    cordero: "lamb",
    pato: "duck",
    cerdo: "pork",
    puerco: "pork",
  };

  const spanishForms: Record<string, string> = {
    tocino: "bacon",
    panceta: "bacon",
    salchicha: "sausage",
    salchichas: "sausages",
    jamon: "ham",
    salami: "salami",
    pepperoni: "pepperoni",
    chorizo: "chorizo",
  };

  const spanishPattern = /(?<![\p{L}\p{N}_])(tocino|panceta|salchichas?|jam[oó]n|salami|pepperoni|chorizo)[ \t]{1,8}de[ \t]{1,8}(pavo|pollo|res|vacuno|ternera|cordero|pato|cerdo|puerco)(?![\p{L}\p{N}_])/giu;

  const matches = [
    ...Array.from(text.matchAll(pattern), match => ({
      start: match.index!,
      originalText: match[0],
      proteinSource: match[1].toLowerCase(),
      form: match[2].toLowerCase(),
    })),
    ...Array.from(text.matchAll(spanishPattern), match => ({
      start: match.index!,
      originalText: match[0],
      proteinSource: spanishSources[match[2].toLowerCase()],
      form: spanishForms[
        match[1].toLowerCase().replace("ó", "o")
      ],
    })),
  ].sort((a, b) => a.start - b.start);

  // Overlapping identities are ambiguous. Preserve their original
  // text rather than selecting a potentially incorrect protein source.
  const unambiguousMatches = matches.filter((match, index) => {
    const end = match.start + match.originalText.length;

    return !matches.some((other, otherIndex) => {
      if (index === otherIndex) return false;

      const otherEnd = other.start + other.originalText.length;

      return match.start < otherEnd && other.start < end;
    });
  });

  return unambiguousMatches.map(match => ({
    start: match.start,
    end: match.start + match.originalText.length,
    proteinSource: match.proteinSource,
    meaning: FoodMeaningV1Schema.parse({
      version: 1,
      originalText: match.originalText,
      concept: {
        kind: "ingredient_led",
        canonicalName: `${match.proteinSource} ${match.form}`,
        source: "semantic_inference",
      },
      cuisine: null,
      components: [],
      uncertainty: "resolved",
    }),
  }));
}