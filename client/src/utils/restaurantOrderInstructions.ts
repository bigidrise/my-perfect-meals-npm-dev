const ORDER_INSTRUCTION_KEYS: Record<string, string> = {
  "Ask if the restaurant is kosher-certified or uses kosher-certified ingredients": "restaurantOrdering.instruction01",
  "Confirm meat and dairy are not served together in the same dish": "restaurantOrdering.instruction02",
  "Ask about shellfish — shrimp, crab, lobster, and clams are not kosher": "restaurantOrdering.instruction03",
  "Avoid pork and pork-derived products (bacon, lard, ham)": "restaurantOrdering.instruction04",
  "Ask if wine or grape products in sauces are kosher-certified": "restaurantOrdering.instruction05",
  "Confirm gelatin-containing items (desserts, marshmallows) are kosher-certified or avoided": "restaurantOrdering.instruction06",
  "Confirm no butter, cream, or cheese sauces are served on or with the meat": "restaurantOrdering.instruction07",
  "Ask that utensils and cooking surfaces are kept separate from dairy": "restaurantOrdering.instruction08",
  "If the dish contains meat, confirm no dairy (butter, cheese, cream) is in the recipe": "restaurantOrdering.instruction09",
  "Ask if the meat is halal-certified (hand-slaughtered with proper blessing)": "restaurantOrdering.instruction10",
  "Avoid pork and pork-derived products (bacon, lard, pepperoni, ham)": "restaurantOrdering.instruction11",
  "Confirm no alcohol is used in sauces, marinades, or cooking — including wine, beer, or sake": "restaurantOrdering.instruction12",
  "Ask if vanilla extract or flavor syrups are halal-certified (alcohol-free alternatives)": "restaurantOrdering.instruction13",
  "Confirm oyster sauce and Worcestershire sauce are halal-certified or excluded": "restaurantOrdering.instruction14",
  "Ask about gelatin in desserts — must be halal-certified or plant-based": "restaurantOrdering.instruction15",
  "Specifically confirm the protein is sourced from a halal-certified supplier": "restaurantOrdering.instruction16",
  "Confirm the base broth is made without wine, beer, or non-halal animal stock": "restaurantOrdering.instruction17",
  "Ask if the dish contains bacon, pork, or chicken": "restaurantOrdering.instruction18",
  "Request no meat-based broths or stocks": "restaurantOrdering.instruction19",
  "Confirm only fish or seafood protein is used": "restaurantOrdering.instruction20",
  "Avoid meat-based garnishes or toppings": "restaurantOrdering.instruction21",
  "Confirm no bacon or pork fat is used in the base": "restaurantOrdering.instruction22",
  "Ask if any dairy (butter, milk, cream, cheese) is used": "restaurantOrdering.instruction23",
  "Request plant-based oils instead of butter": "restaurantOrdering.instruction24",
  "Avoid animal-based broths or sauces": "restaurantOrdering.instruction25",
  "Confirm fillings contain no meat, chicken, or pork": "restaurantOrdering.instruction26",
  "Ask if cooking surfaces are shared with meat items": "restaurantOrdering.instruction27",
  "Request extra beans or grilled vegetables for better protein balance": "restaurantOrdering.instruction28",
  "Cheese and sour cream are fine — no need to remove them": "restaurantOrdering.instruction29",
  "Confirm the sauce is not made with meat or animal-based broth": "restaurantOrdering.instruction30",
  "Ask for sauce on the side to control portions": "restaurantOrdering.instruction31",
  "Cheese is vegetarian-safe — no need to remove it": "restaurantOrdering.instruction32",
  "If protein feels low, consider adding a side of beans or an egg-based starter": "restaurantOrdering.instruction33",
  "Confirm toppings contain no meat, anchovies, or pepperoni": "restaurantOrdering.instruction34",
  "Cheese and dairy toppings are vegetarian-safe": "restaurantOrdering.instruction35",
  "Ask about the sauce base — confirm no meat-based ingredients": "restaurantOrdering.instruction36",
  "Consider adding extra vegetables or an egg topping for more protein": "restaurantOrdering.instruction37",
  "Confirm no meat-based toppings or croutons cooked in meat fat": "restaurantOrdering.instruction38",
  "Cheese and egg toppings are vegetarian-safe and add protein": "restaurantOrdering.instruction39",
  "If protein feels low, ask about adding beans, chickpeas, or a boiled egg": "restaurantOrdering.instruction40",
  "Confirm the base is built without chicken or beef broth": "restaurantOrdering.instruction41",
  "Ask about shared cooking surfaces if the kitchen handles meat": "restaurantOrdering.instruction42",
  "Dairy toppings like cheese or Greek yogurt are vegetarian-safe": "restaurantOrdering.instruction43",
  "Consider adding extra legumes or a fried egg for more protein": "restaurantOrdering.instruction44",
  "Ask if the base broth is vegetable-based — not chicken or beef stock": "restaurantOrdering.instruction45",
  "Confirm no hidden meat pieces or garnishes": "restaurantOrdering.instruction46",
  "Dairy cream in the soup is vegetarian-safe": "restaurantOrdering.instruction47",
  "Request a side of bread or beans if you need more substance": "restaurantOrdering.instruction48",
  "Confirm no meat, poultry, or seafood is in the dish": "restaurantOrdering.instruction49",
  "Ask if any sauces or broths are made with animal-based stock": "restaurantOrdering.instruction50",
  "Dairy and eggs are vegetarian-safe — no need to avoid them": "restaurantOrdering.instruction51",
  "Check for hidden meat in garnishes or toppings": "restaurantOrdering.instruction52",
  "Ask to remove bread, rice, or pasta from the dish": "restaurantOrdering.instruction53",
  "Request extra vegetables instead of starches": "restaurantOrdering.instruction54",
  "Confirm no added sugars or sweet sauces are used": "restaurantOrdering.instruction55",
  "Prioritize protein and healthy fats in your order": "restaurantOrdering.instruction56",
  "Ask to remove grains, dairy, and legumes from the dish": "restaurantOrdering.instruction57",
  "Request simple preparation — grilled, baked, or roasted": "restaurantOrdering.instruction58",
  "Avoid processed sauces or dressings": "restaurantOrdering.instruction59",
  "Confirm no refined oils or additives are used": "restaurantOrdering.instruction60",
  "Request olive oil instead of butter or heavy fats": "restaurantOrdering.instruction61",
  "Ask for lean proteins — fish, chicken, or legumes": "restaurantOrdering.instruction62",
  "Request light sauces or dressings on the side": "restaurantOrdering.instruction63",
  "Ask for extra vegetables or salad as a side": "restaurantOrdering.instruction64",
  "Confirm no eggs are included": "restaurantOrdering.instruction65",
  "Ask for dressing on the side": "restaurantOrdering.instruction66"
};

export function getOrderInstructionKey(instruction: string): string {
  return ORDER_INSTRUCTION_KEYS[instruction] ?? instruction;
}

const DIET_SKIP = new Set(["no-restriction", "no_restriction", "none", "", "omnivore"]);

export function getOrderInstructions(diet: string, mealName: string): string[] {
  const normalizedMeal = mealName.toLowerCase();
  const normalizedDiet = diet.toLowerCase().trim();

  if (!normalizedDiet || DIET_SKIP.has(normalizedDiet)) return [];

  const instructions: string[] = [];

  switch (normalizedDiet) {
    case "kosher":
      instructions.push(
        "Ask if the restaurant is kosher-certified or uses kosher-certified ingredients",
        "Confirm meat and dairy are not served together in the same dish",
        "Ask about shellfish — shrimp, crab, lobster, and clams are not kosher",
        "Avoid pork and pork-derived products (bacon, lard, ham)",
        "Ask if wine or grape products in sauces are kosher-certified",
        "Confirm gelatin-containing items (desserts, marshmallows) are kosher-certified or avoided",
      );
      if (
        normalizedMeal.includes("steak") ||
        normalizedMeal.includes("burger") ||
        normalizedMeal.includes("beef") ||
        normalizedMeal.includes("chicken") ||
        normalizedMeal.includes("lamb")
      ) {
        instructions.push(
          "Confirm no butter, cream, or cheese sauces are served on or with the meat",
          "Ask that utensils and cooking surfaces are kept separate from dairy",
        );
      }
      if (
        normalizedMeal.includes("pasta") ||
        normalizedMeal.includes("pizza") ||
        normalizedMeal.includes("bread")
      ) {
        instructions.push(
          "If the dish contains meat, confirm no dairy (butter, cheese, cream) is in the recipe",
        );
      }
      break;

    case "halal":
      instructions.push(
        "Ask if the meat is halal-certified (hand-slaughtered with proper blessing)",
        "Avoid pork and pork-derived products (bacon, lard, pepperoni, ham)",
        "Confirm no alcohol is used in sauces, marinades, or cooking — including wine, beer, or sake",
        "Ask if vanilla extract or flavor syrups are halal-certified (alcohol-free alternatives)",
        "Confirm oyster sauce and Worcestershire sauce are halal-certified or excluded",
        "Ask about gelatin in desserts — must be halal-certified or plant-based",
      );
      if (
        normalizedMeal.includes("steak") ||
        normalizedMeal.includes("burger") ||
        normalizedMeal.includes("chicken") ||
        normalizedMeal.includes("lamb") ||
        normalizedMeal.includes("beef")
      ) {
        instructions.push(
          "Specifically confirm the protein is sourced from a halal-certified supplier",
        );
      }
      if (
        normalizedMeal.includes("soup") ||
        normalizedMeal.includes("stew") ||
        normalizedMeal.includes("broth") ||
        normalizedMeal.includes("bisque")
      ) {
        instructions.push(
          "Confirm the base broth is made without wine, beer, or non-halal animal stock",
        );
      }
      break;

    case "pescatarian":
      instructions.push(
        "Ask if the dish contains bacon, pork, or chicken",
        "Request no meat-based broths or stocks",
        "Confirm only fish or seafood protein is used",
        "Avoid meat-based garnishes or toppings",
      );
      if (
        normalizedMeal.includes("chowder") ||
        normalizedMeal.includes("soup") ||
        normalizedMeal.includes("bisque") ||
        normalizedMeal.includes("gravy")
      ) {
        instructions.push("Confirm no bacon or pork fat is used in the base");
      }
      break;

    case "vegan":
      instructions.push(
        "Ask if any dairy (butter, milk, cream, cheese) is used",
        "Confirm no eggs are included",
        "Request plant-based oils instead of butter",
        "Avoid animal-based broths or sauces",
      );
      break;

    case "vegetarian": {
      // Pattern-matched instructions — specific per dish type, then generic fallback
      if (normalizedMeal.includes("taco") || normalizedMeal.includes("burrito") || normalizedMeal.includes("wrap") || normalizedMeal.includes("quesadilla")) {
        instructions.push(
          "Confirm fillings contain no meat, chicken, or pork",
          "Ask if cooking surfaces are shared with meat items",
          "Request extra beans or grilled vegetables for better protein balance",
          "Cheese and sour cream are fine — no need to remove them",
        );
      } else if (normalizedMeal.includes("pasta") || normalizedMeal.includes("marinara") || normalizedMeal.includes("shells") || normalizedMeal.includes("lasagna") || normalizedMeal.includes("noodle") || normalizedMeal.includes("spaghetti") || normalizedMeal.includes("linguine") || normalizedMeal.includes("fettuccine")) {
        instructions.push(
          "Confirm the sauce is not made with meat or animal-based broth",
          "Ask for sauce on the side to control portions",
          "Cheese is vegetarian-safe — no need to remove it",
          "If protein feels low, consider adding a side of beans or an egg-based starter",
        );
      } else if (normalizedMeal.includes("pizza")) {
        instructions.push(
          "Confirm toppings contain no meat, anchovies, or pepperoni",
          "Cheese and dairy toppings are vegetarian-safe",
          "Ask about the sauce base — confirm no meat-based ingredients",
          "Consider adding extra vegetables or an egg topping for more protein",
        );
      } else if (normalizedMeal.includes("salad")) {
        instructions.push(
          "Ask for dressing on the side",
          "Confirm no meat-based toppings or croutons cooked in meat fat",
          "Cheese and egg toppings are vegetarian-safe and add protein",
          "If protein feels low, ask about adding beans, chickpeas, or a boiled egg",
        );
      } else if (normalizedMeal.includes("bowl") || normalizedMeal.includes("rice") || normalizedMeal.includes("grain")) {
        instructions.push(
          "Confirm the base is built without chicken or beef broth",
          "Ask about shared cooking surfaces if the kitchen handles meat",
          "Dairy toppings like cheese or Greek yogurt are vegetarian-safe",
          "Consider adding extra legumes or a fried egg for more protein",
        );
      } else if (normalizedMeal.includes("soup") || normalizedMeal.includes("stew") || normalizedMeal.includes("chowder") || normalizedMeal.includes("bisque")) {
        instructions.push(
          "Ask if the base broth is vegetable-based — not chicken or beef stock",
          "Confirm no hidden meat pieces or garnishes",
          "Dairy cream in the soup is vegetarian-safe",
          "Request a side of bread or beans if you need more substance",
        );
      } else {
        // Generic vegetarian fallback
        instructions.push(
          "Confirm no meat, poultry, or seafood is in the dish",
          "Ask if any sauces or broths are made with animal-based stock",
          "Dairy and eggs are vegetarian-safe — no need to avoid them",
          "Check for hidden meat in garnishes or toppings",
        );
      }
      break;
    }

    case "keto":
      instructions.push(
        "Ask to remove bread, rice, or pasta from the dish",
        "Request extra vegetables instead of starches",
        "Confirm no added sugars or sweet sauces are used",
        "Prioritize protein and healthy fats in your order",
      );
      break;

    case "paleo":
      instructions.push(
        "Ask to remove grains, dairy, and legumes from the dish",
        "Request simple preparation — grilled, baked, or roasted",
        "Avoid processed sauces or dressings",
        "Confirm no refined oils or additives are used",
      );
      break;

    case "mediterranean":
      instructions.push(
        "Request olive oil instead of butter or heavy fats",
        "Ask for lean proteins — fish, chicken, or legumes",
        "Request light sauces or dressings on the side",
        "Ask for extra vegetables or salad as a side",
      );
      break;

    default:
      break;
  }

  return instructions;
}
