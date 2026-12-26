/**
 * The safety rules. Pure functions with no database and no AI,
 * so they can be tested exhaustively and cannot be talked out of a decision.
 */
export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

/** The allergens the dataset records. */
export const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;

/** Orders above this total need a second, separate yes. */
export const EXTRA_CONFIRMATION_ABOVE = 2000;

export type DishFacts = {
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  allergens: string[];
};
export type Constraints = { diet: Diet; allergens: string[] };
export type Violation = { rule: "ALLERGEN_BLOCKED" | "DIET_BLOCKED"; reason: string };

const DIET_ALIASES: Record<string, Diet> = {
  veg: "veg", vegetarian: "veg", jain: "jain",
  eggetarian: "eggetarian", egg: "eggetarian",
  nonveg: "nonveg", nonvegetarian: "nonveg",
};

export function parseDiet(value: string): Diet | null {
  return DIET_ALIASES[value.toLowerCase().replace(/[^a-z]/g, "")] ?? null;
}

const ALLERGEN_ALIASES: Record<string, string[]> = {
  nut: ["peanut", "tree_nut"], treenut: ["tree_nut"], groundnut: ["peanut"],
  cashew: ["tree_nut"], almond: ["tree_nut"], walnut: ["tree_nut"], pistachio: ["tree_nut"],
  milk: ["dairy"], lactose: ["dairy"], paneer: ["dairy"], cheese: ["dairy"],
  wheat: ["gluten"], soya: ["soy"], soybean: ["soy"],
  prawn: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"], crustacean: ["shellfish"],
};

/** Turns "Peanuts" or "tree nuts" into the dataset's words. Unknown allergens are kept, never dropped. */
export function normaliseAllergens(values: string[]): string[] {
  const result = new Set<string>();
  for (const value of values) {
    const words = value.trim().toLowerCase().replace(/[\s-]+/g, "_").replace(/_?(allergy|free)$/, "");
    if (!words || words === "none") continue;
    const singular = words.replace(/s$/, "");
    const known = (ALLERGENS as readonly string[]).find((a) => a === words || a === singular);
    const mapped = known ? [known] : ALLERGEN_ALIASES[singular.replace(/_/g, "")] ?? [singular];
    mapped.forEach((a) => result.add(a));
  }
  return [...result].sort();
}

/** " paneer tikka salad " — padded so that only whole words match. */
const asWords = (text: string) => ` ${text.toLowerCase().replace(/[^a-z]+/g, " ").trim()} `;

export function dietAllows(diet: Diet, dish: DishFacts): boolean {
  switch (diet) {
    case "nonveg": return true;
    case "eggetarian": return dish.vegType !== "nonveg";
    case "veg": return dish.vegType === "veg";
    case "jain": return dish.vegType === "veg" && dish.jainFriendly;
  }
}

/** Every reason this dish is unsafe for this person. An empty list means it is allowed. */
export function checkDish(dish: DishFacts, who: Constraints): Violation[] {
  const violations: Violation[] = [];
  for (const allergen of who.allergens) {
    // The dataset does not track every allergen (fish, for example), so also look at the name.
    const inName = asWords(dish.name).includes(asWords(allergen));
    if (dish.allergens.includes(allergen) || inName) {
      violations.push({ rule: "ALLERGEN_BLOCKED", reason: `contains ${allergen.replace(/_/g, " ")}` });
    }
  }
  if (!dietAllows(who.diet, dish)) {
    violations.push({ rule: "DIET_BLOCKED", reason: `does not fit a ${who.diet} diet` });
  }
  return violations;
}

/** Allergens we were told about but the restaurants do not report. The user must be warned. */
export function untrackedAllergens(allergens: string[]): string[] {
  return allergens.filter((a) => !(ALLERGENS as readonly string[]).includes(a));
}

/** Sent with every list of dishes, because assistants like to turn "none listed" into "peanut-free". */
export function allergenNote(allergens: string[]): string | null {
  const listed = allergens.filter((a) => (ALLERGENS as readonly string[]).includes(a)).map((a) => a.replace(/_/g, " "));
  if (listed.length === 0) return null;
  return `Dishes this user can order have no ${listed.join(" or ")} listed by the restaurant. That is not a guarantee. `
    + `Say "no ${listed[0]} listed", never "${listed[0]}-free" or "safe for your allergy".`;
}

export function extraConfirmationReasons(total: number, budget: number | null): string[] {
  const reasons: string[] = [];
  if (total > EXTRA_CONFIRMATION_ABOVE) reasons.push(`The total of ₹${total} is above ₹${EXTRA_CONFIRMATION_ABOVE}.`);
  if (budget !== null && total > budget) reasons.push(`The total of ₹${total} is over your budget of ₹${budget}.`);
  return reasons;
}
