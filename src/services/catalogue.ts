import { and, eq, isNull } from "drizzle-orm";
import { RuleError } from "@/core/errors";
import { etaMinutes } from "@/core/geo";
import { mealAt, suitsMeal, type Meal } from "@/core/meals";
import { allergenNote, checkDish, normaliseAllergens, untrackedAllergens, type Constraints } from "@/core/policy";
import { solveCart } from "@/core/solver";
import type { Db } from "@/db/client";
import { dishes, orders, restaurants } from "@/db/schema";
import type { User } from "./accounts";

export type Restaurant = typeof restaurants.$inferSelect;
export type Dish = typeof dishes.$inferSelect;

export type SearchFilters = {
  query?: string; cuisine?: string; veg_only?: boolean; max_price?: number; min_rating?: number;
  max_eta_minutes?: number; min_spice?: number; max_spice?: number;
  exclude_allergens?: string[]; include_closed?: boolean; limit?: number;
  ordered_before?: boolean; people?: number; max_order_total?: number; meal?: Meal | "now";
};

const NOISE = new Set(["a", "an", "the", "some", "food", "dish", "from", "with", "and", "or", "for", "me", "please"]);

function searchWords(text: string) {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !NOISE.has(w))
    .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));
}

/** What the outside world sees of a restaurant. The description is left out on purpose: it is untrusted. */
function publicRestaurant(r: Restaurant) {
  return {
    id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, rating: r.rating,
    is_open: r.isOpen, open_hours: r.openHours, price_band: r.priceBand,
  };
}

function publicDish(d: Dish, r: Restaurant, user: User) {
  return {
    id: d.id, name: d.name, price: d.price, veg_type: d.vegType, jain_friendly: d.jainFriendly,
    spice_level: d.spiceLevel, allergens_listed: d.allergens, rating: d.rating,
    eta_minutes: etaMinutes(d.prepMinutes, r, user),
  };
}

type Row = { dish: Dish; restaurant: Restaurant };

/** Each filter as a separate named test, so we can tell the user which one removed the results. */
function buildTests(f: SearchFilters, user: User, usual: Map<string, number>) {
  const tests: Record<string, (row: Row) => boolean> = {};
  if (f.ordered_before) tests.ordered_before = ({ dish }) => usual.has(dish.id);
  if (!f.include_closed) tests.open_now = ({ restaurant }) => restaurant.isOpen;
  if (f.query) {
    const words = searchWords(f.query);
    tests.query = ({ dish, restaurant }) => {
      const text = `${dish.name} ${restaurant.name} ${restaurant.cuisine}`.toLowerCase();
      return words.every((w) => text.includes(w));
    };
  }
  if (f.cuisine) {
    const cuisine = f.cuisine.trim().toLowerCase();
    tests.cuisine = ({ restaurant }) => restaurant.cuisine.toLowerCase() === cuisine;
  }
  if (f.veg_only) tests.veg_only = ({ dish }) => dish.vegType === "veg";
  if (f.max_price !== undefined) tests.max_price = ({ dish }) => dish.price <= f.max_price!;
  if (f.min_rating !== undefined) tests.min_rating = ({ restaurant }) => restaurant.rating >= f.min_rating!;
  if (f.min_spice !== undefined) tests.min_spice = ({ dish }) => dish.spiceLevel >= f.min_spice!;
  if (f.max_spice !== undefined) tests.max_spice = ({ dish }) => dish.spiceLevel <= f.max_spice!;
  if (f.max_eta_minutes !== undefined) {
    tests.max_eta_minutes = ({ dish, restaurant }) => etaMinutes(dish.prepMinutes, restaurant, user) <= f.max_eta_minutes!;
  }
  return tests;
}

/** How many of each dish this user has ordered. This is Twiggy's memory of "my usual". */
async function orderedBefore(db: Db, user: User) {
  const counts = new Map<string, number>();
  const past = await db.select({ quote: orders.quote }).from(orders)
    .where(and(eq(orders.userId, user.id), isNull(orders.cancelledAt)));
  for (const { quote } of past) {
    for (const item of quote.items) counts.set(item.dish_id, (counts.get(item.dish_id) ?? 0) + item.quantity);
  }
  return counts;
}

/** The dataset does not mark desserts, so this lists them. Four custards are not a dinner for four. */
const SWEETS = /custard|brownie|gulab jamun|rasmalai|chikki/i;

/** The best complete cart from each restaurant, best first. */
function suggestCarts(groups: Row[][], user: User, people: number, maxTotal?: number) {
  const carts = groups.flatMap((rows) => {
    // Only open restaurants: a suggestion must be something the user can order now.
    if (!rows[0]!.restaurant.isOpen) return [];
    const solved = solveCart(rows.map((r) => r.dish), people, maxTotal);
    if (!solved) return [];
    const { restaurant } = rows[0]!;
    const items = solved.picks.map(({ id, quantity }) => {
      const { dish } = rows.find((r) => r.dish.id === id)!;
      return { dish_id: id, name: dish.name, quantity, unit_price: dish.price, prep: dish.prepMinutes };
    });
    return [{
      score: solved.score, restaurant_id: restaurant.id, restaurant_name: restaurant.name,
      items: items.map(({ prep: _, ...item }) => item), total: solved.total,
      eta_minutes: etaMinutes(Math.max(...items.map((i) => i.prep)), restaurant, user),
    }];
  });
  return carts.sort((a, b) => b.score - a.score || a.total - b.total).slice(0, 3).map(({ score: _, ...cart }) => cart);
}

/** The least this group could pay, used to explain why a limit cannot be met. */
function lowestTotal(groups: Row[][], people: number) {
  const prices = groups.filter((g) => g[0]!.restaurant.isOpen).map((g) => Math.min(...g.map((r) => r.dish.price)) * people);
  return prices.length > 0 ? Math.min(...prices) : null;
}

export async function searchRestaurants(db: Db, user: User, filters: SearchFilters) {
  const who: Constraints = {
    diet: user.diet,
    allergens: normaliseAllergens([...user.allergens, ...(filters.exclude_allergens ?? [])]),
  };
  const rows: Row[] = await db.select({ dish: dishes, restaurant: restaurants }).from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(restaurants.city, user.city));

  const usual = filters.ordered_before ? await orderedBefore(db, user) : new Map<string, number>();
  const times = (d: { id: string }) => usual.get(d.id) ?? 0;
  // Dishes that suit the meal come first. Nothing is hidden, so this can never cause an empty result.
  const meal = filters.meal === "now" ? mealAt(new Date()) : filters.meal;
  const suits = (d: { name: string }) => Number(meal !== undefined && suitsMeal(meal, d.name));
  const tests = Object.entries(buildTests(filters, user, usual));
  const matching = rows.filter((row) => tests.every(([, test]) => test(row)));
  const safe = matching.filter((row) => checkDish(row.dish, who).length === 0);

  const byRestaurant = new Map<string, Row[]>();
  for (const row of safe) {
    const group = byRestaurant.get(row.restaurant.id);
    if (group) group.push(row);
    else byRestaurant.set(row.restaurant.id, [row]);
  }
  // A dish that costs more than the whole order may cost can never be part of it.
  const affordable = [...byRestaurant.values()]
    .map((rows) => rows.filter((r) => filters.max_order_total === undefined || r.dish.price <= filters.max_order_total))
    .filter((rows) => rows.length > 0);
  const results = affordable.map((group) => {
    const { restaurant } = group[0]!;
    const matches = group.map((row) => ({
      ...publicDish(row.dish, restaurant, user), ...(meal && { suits_meal: suits(row.dish) === 1 }),
    })).sort((a, b) => times(b) - times(a) || suits(b) - suits(a) || b.rating - a.rating || a.price - b.price);
    return {
      ...publicRestaurant(restaurant),
      fastest_eta_minutes: Math.min(...matches.map((m) => m.eta_minutes)),
      matching_dish_count: matches.length,
      matching_dishes: matches.slice(0, 5),
    };
  }).sort((a, b) => times(b.matching_dishes[0]!) - times(a.matching_dishes[0]!)
    || suits(b.matching_dishes[0]!) - suits(a.matching_dishes[0]!)
    || b.rating - a.rating || a.fastest_eta_minutes - b.fastest_eta_minutes);

  const group = filters.people ?? (filters.max_order_total === undefined ? undefined : 1);
  const askedForDish = Boolean(filters.query || filters.cuisine || filters.ordered_before);
  const groups = [...byRestaurant.values()]
    .map((rows) => rows.filter((r) => askedForDish || !SWEETS.test(r.dish.name))).filter((rows) => rows.length > 0);

  // With no results, find which single filter to drop, so the agent can offer a real alternative.
  const relax = safe.length > 0 ? [] : tests.map(([name]) => ({
    drop_filter: name,
    safe_dishes_found: rows.filter((row) =>
      tests.every(([other, test]) => other === name || test(row)) && checkDish(row.dish, who).length === 0).length,
  })).filter((option) => option.safe_dishes_found > 0);

  return {
    city: user.city,
    applied_diet: who.diet,
    applied_allergens: who.allergens,
    allergen_note: allergenNote(who.allergens),
    meal: meal ?? null,
    total_restaurants: results.length,
    restaurants: results.slice(0, filters.limit ?? 5),
    suggested_carts: group ? suggestCarts(groups, user, group, filters.max_order_total) : [],
    lowest_possible_total: group ? lowestTotal(groups, group) : null,
    blocked_by_profile: matching.length - safe.length,
    relax_options: relax,
    warnings: [
      ...allergenWarnings(who.allergens),
      ...(filters.query && /[^\p{Script=Latin}\p{Script=Common}]/u.test(filters.query)
        ? ["Dish names are in English letters, so words in another script were not searched for. Search again in English letters."] : []),
    ],
  };
}

export function allergenWarnings(allergens: string[]) {
  return untrackedAllergens(allergens).map((a) =>
    `Restaurants do not report ${a.replace(/_/g, " ")}, so we cannot confirm that a dish is free of it.`);
}

export async function getMenu(db: Db, user: User, restaurantId: string, excludeAllergens: string[] = []) {
  const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId.trim().toUpperCase()));
  if (!restaurant) throw new RuleError("RESTAURANT_NOT_FOUND", `There is no restaurant with id ${restaurantId}.`, 404);
  const who = { diet: user.diet, allergens: normaliseAllergens([...user.allergens, ...excludeAllergens]) };
  const menu = await db.select().from(dishes).where(eq(dishes.restaurantId, restaurant.id)).orderBy(dishes.id);

  return {
    restaurant: publicRestaurant(restaurant),
    dishes: menu.map((dish) => {
      const reasons = checkDish(dish, who).map((v) => v.reason);
      return { ...publicDish(dish, restaurant, user), can_order: reasons.length === 0, blocked_reasons: reasons };
    }).sort((a, b) => Number(b.can_order) - Number(a.can_order)),
    allergen_note: allergenNote(who.allergens),
    warnings: allergenWarnings(who.allergens),
  };
}

export async function findDish(db: Db, dishId: string): Promise<Row> {
  const [row] = await db.select({ dish: dishes, restaurant: restaurants }).from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(dishes.id, dishId.trim().toUpperCase()));
  if (!row) throw new RuleError("DISH_NOT_FOUND", `There is no dish with id ${dishId}.`, 404);
  return row;
}
