/**
 * Anti-Inflammatory Guardrail Rules
 * 
 * Defines blocked and preferred ingredients for anti-inflammatory diet.
 * Used by the guardrail engine to filter AI meal generation.
 */

import type { GuardrailRules } from '../types';

export const antiInflammatoryRules: GuardrailRules = {
  dietType: 'anti-inflammatory',
  
  blockedIngredients: [
    // Seed oils and inflammatory fats
    'canola oil',
    'soybean oil',
    'corn oil',
    'vegetable oil',
    'vegetable blend oil',
    'margarine',
    'shortening',
    'hydrogenated oil',
    'partially hydrogenated oil',
    
    // Inflammatory dairy
    'heavy cream',
    'cream cheese',
    'processed cheese',
    'american cheese',
    'cheese whiz',
    'velveeta',
    
    // Processed meats — always hard-blocked (genuinely inflammatory)
    'bacon',
    'ham',
    'sausage',
    'hot dog',
    'bratwurst',
    'salami',
    'pepperoni',
    'bologna',
    'prosciutto',
    'pancetta',
    
    // Refined sugars
    'white sugar',
    'granulated sugar',
    'brown sugar',
    'corn syrup',
    'high fructose corn syrup',
    'agave nectar',
    'candy',
    'gummy',
    
    // Refined flour products
    'white flour',
    'all-purpose flour',
    'white bread',
    'white pasta',
    'white rice',
    
    // Fried and processed foods
    'french fries',
    'fried chicken',
    'fried fish',
    'onion rings',
    'chips',
    'potato chips',
    'doritos',
    'cheetos',
    'crackers',
    
    // Processed snacks
    'cookies',
    'cake',
    'pastry',
    'donut',
    'muffin',
    'croissant'
  ],
  
  preferredIngredients: [
    // Anti-inflammatory proteins
    'salmon',
    'wild salmon',
    'tuna',
    'sardines',
    'mackerel',
    'anchovies',
    'chicken breast',
    'turkey breast',
    'turkey',
    'eggs',
    
    // Healthy fats
    'olive oil',
    'extra virgin olive oil',
    'avocado oil',
    'avocado',
    'almonds',
    'walnuts',
    'cashews',
    'chia seeds',
    'flax seeds',
    'hemp seeds',
    
    // Berries and fruits
    'blueberries',
    'strawberries',
    'raspberries',
    'blackberries',
    'cherries',
    'oranges',
    'grapefruit',
    'kiwi',
    'pomegranate',
    
    // Leafy greens and vegetables
    'spinach',
    'kale',
    'arugula',
    'swiss chard',
    'collard greens',
    'broccoli',
    'cauliflower',
    'brussels sprouts',
    'cabbage',
    'bok choy',
    'bell peppers',
    'tomatoes',
    'carrots',
    'beets',
    'sweet potatoes',
    
    // Anti-inflammatory spices
    'turmeric',
    'ginger',
    'garlic',
    'cinnamon',
    'basil',
    'oregano',
    'rosemary',
    'thyme',
    'black pepper',
    
    // Whole grains
    'quinoa',
    'brown rice',
    'farro',
    'oats',
    'steel cut oats',
    'buckwheat',
    
    // Legumes
    'lentils',
    'chickpeas',
    'black beans',
    'kidney beans'
  ],
  
  promptGuidance: `
ANTI-INFLAMMATORY DIET REQUIREMENTS:
- Use ONLY anti-inflammatory cooking oils (olive oil, avocado oil)
- NEVER use seed oils (canola, soybean, corn, vegetable oil)
- Default protein: fatty fish (salmon, tuna, sardines), chicken, or turkey
- Limit red meat (beef, steak, lamb, pork) by default — when no cut is specified, use lean cuts (sirloin, tenderloin, eye of round, flank, filet mignon) at 4–6 oz. If the user explicitly names a cut (e.g., prime rib, ribeye, T-bone), honor that exact cut at a 4–6 oz portion, roast/grill/broil with olive oil or avocado oil and herbs (no heavy cream or butter sauces; use beef broth au jus or Greek yogurt horseradish), and pair with anti-inflammatory sides
- NEVER use processed meats: bacon, sausage, hot dogs, salami, pepperoni, bologna, prosciutto, pancetta
- Include colorful vegetables and berries
- Use anti-inflammatory spices (turmeric, ginger, garlic)
- Choose whole grains over refined (quinoa, brown rice, oats)
- Avoid all processed foods, fried foods, and refined sugars
- Limit dairy; if using, choose fermented options (Greek yogurt)
`
};

/**
 * Match a complete prohibited food concept, never a component of that concept.
 * Keep descriptions intact: an allowed oil or a "free" claim is not an exemption
 * for a prohibited food also named in the ingredient.
 */
function normalizeIngredientName(value: string): string {
  return value.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "")
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

const blockedFoodAliases: Readonly<Record<string, readonly string[]>> = {
  "onion rings": ["onionring", "onionrings", "rings of onion", "rings of onions"],
  "french fries": ["fries", "frenchfries"],
  "hot dog": ["hotdog", "hotdogs", "frankfurter", "frankfurters"],
  "donut": ["doughnut", "doughnuts"],
  "all-purpose flour": ["all purpose wheat flour", "ap flour"],
  "canola oil": ["rapeseed oil"],
  "corn oil": ["maize oil"],
  "fried chicken": ["chicken fried"],
  "fried fish": ["fish fried"],
};

function wordForms(word: string): string[] {
  const irregular: Record<string, string> = {
    fries: "fry", cookies: "cookie", pastries: "pastry", candies: "candy", gummies: "gummy",
  };
  const singular = irregular[word] ??
    (word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);
  const plural = singular.endsWith("y") ? `${singular.slice(0, -1)}ies`
    : singular.endsWith("s") ? `${singular}es` : `${singular}s`;
  return [...new Set([word, singular, plural])];
}

function containsFoodPhrase(ingredient: string, food: string): boolean {
  // Names are normalized before building the regex; every token is letters or
  // digits, so neither ingredient text nor blocklist punctuation is regex code.
  const phrase = normalizeIngredientName(food).split(" ")
    .map(word => `(?:${wordForms(word).join("|")})`).join(" +");
  return new RegExp(`(?:^| )${phrase}(?: |$)`, "u").test(ingredient);
}

export function isBlockedIngredient(ingredient: string): boolean {
  const normalized = normalizeIngredientName(ingredient);
  if (!normalized) return true;
  // These unqualified materials were already blocked by the old matcher.
  // Without their type, they cannot establish a permitted oil/grain/dairy source.
  // Whole foods such as onion, corn, potato, chicken and fish are NOT fragments
  // of a prohibited prepared food simply because their names occur in one.
  if (["oil", "sugar", "flour", "cheese", "cream", "rice", "bread", "pasta"].includes(normalized)) return true;
  return antiInflammatoryRules.blockedIngredients.some(blocked =>
    containsFoodPhrase(normalized, blocked) ||
    (blockedFoodAliases[blocked] ?? []).some(alias =>
      // Do not stem aliases: noun "fries" must not turn the verb "fry" into fries.
      ` ${normalized} `.includes(` ${normalizeIngredientName(alias)} `),
    ),
  );
}

/**
 * Check if an ingredient is preferred for anti-inflammatory diet
 */
export function isPreferredIngredient(ingredient: string): boolean {
  const normalized = ingredient.toLowerCase().trim();
  return antiInflammatoryRules.preferredIngredients.some(preferred => 
    normalized.includes(preferred.toLowerCase()) || 
    preferred.toLowerCase().includes(normalized)
  );
}

/**
 * Filter a list of ingredients, removing blocked ones
 */
export function filterBlockedIngredients(ingredients: string[]): {
  allowed: string[];
  blocked: string[];
} {
  const allowed: string[] = [];
  const blocked: string[] = [];
  
  for (const ingredient of ingredients) {
    if (isBlockedIngredient(ingredient)) {
      blocked.push(ingredient);
    } else {
      allowed.push(ingredient);
    }
  }
  
  return { allowed, blocked };
}
