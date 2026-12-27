import { and, eq, sql } from "drizzle-orm";
import { RuleError } from "@/core/errors";
import { etaMinutes } from "@/core/geo";
import { checkDish, normaliseAllergens, type Constraints } from "@/core/policy";
import type { OrderQuote } from "@/core/types";
import type { Db } from "@/db/client";
import { cartItems, carts, dishes, restaurants } from "@/db/schema";
import type { User } from "./accounts";
import { allergenWarnings, findDish, type Restaurant } from "./catalogue";

export const MAX_QUANTITY = 50;

export const outOfArea = (restaurant: Restaurant, user: User) =>
  new RuleError("OUT_OF_AREA", `${restaurant.name} is in ${restaurant.city} and cannot deliver to ${user.city}.`);

/** Returns the user's cart, creating it if needed, and locks it until the transaction ends. */
export async function lockCart(tx: Db, userId: string) {
  await tx.insert(carts).values({ userId, extraAllergens: [] }).onConflictDoNothing();
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
  return cart!;
}

export async function loadCart(db: Db, user: User) {
  const [cart] = await db.select().from(carts).where(eq(carts.userId, user.id));
  const lines = await db.select({ quantity: cartItems.quantity, dish: dishes }).from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .where(eq(cartItems.userId, user.id)).orderBy(dishes.id);
  let restaurant: Restaurant | null = null;
  if (cart?.restaurantId && lines.length > 0) {
    [restaurant = null] = await db.select().from(restaurants).where(eq(restaurants.id, cart.restaurantId));
  }
  const who: Constraints = {
    diet: user.diet, allergens: normaliseAllergens([...user.allergens, ...(cart?.extraAllergens ?? [])]),
  };
  return { version: cart?.version ?? 0, restaurant, lines, who };
}
export type LoadedCart = Awaited<ReturnType<typeof loadCart>>;

/** Prices always come from the catalogue, never from the caller. */
export function quoteCart(cart: LoadedCart, restaurant: Restaurant, user: User): OrderQuote {
  const items = cart.lines.map(({ dish, quantity }) => ({
    dish_id: dish.id, name: dish.name, quantity, unit_price: dish.price, line_total: dish.price * quantity,
    veg_type: dish.vegType, jain_friendly: dish.jainFriendly, spice_level: dish.spiceLevel,
    allergens_listed: dish.allergens,
  }));
  return {
    restaurant_id: restaurant.id,
    restaurant_name: restaurant.name,
    delivery_address: user.address,
    items,
    total: items.reduce((sum, item) => sum + item.line_total, 0),
    eta_minutes: etaMinutes(Math.max(...cart.lines.map((l) => l.dish.prepMinutes)), restaurant, user),
  };
}

export async function viewCart(db: Db, user: User) {
  const cart = await loadCart(db, user);
  const quote = cart.restaurant ? quoteCart(cart, cart.restaurant, user) : null;
  const total = quote?.total ?? 0;
  const warnings = allergenWarnings(cart.who.allergens);
  if (cart.restaurant && cart.restaurant.city !== user.city) {
    warnings.push(outOfArea(cart.restaurant, user).message);
  }
  if (cart.restaurant && !cart.restaurant.isOpen) warnings.push(`${cart.restaurant.name} is closed.`);
  return {
    restaurant_id: quote?.restaurant_id ?? null,
    restaurant_name: quote?.restaurant_name ?? null,
    items: quote?.items ?? [],
    total,
    eta_minutes: quote?.eta_minutes ?? null,
    budget: user.defaultBudget,
    over_budget: user.defaultBudget !== null && total > user.defaultBudget,
    applied_diet: cart.who.diet,
    applied_allergens: cart.who.allergens,
    warnings,
  };
}

export type CartChange = {
  dish_id: string; quantity?: number; mode?: "add" | "set";
  exclude_allergens?: string[]; replace_cart?: boolean;
};

/** Adds a dish, or sets its exact quantity. Setting 0 removes it. */
export async function changeCart(db: Db, user: User, change: CartChange) {
  const { dish, restaurant } = await findDish(db, change.dish_id);
  const amount = change.quantity ?? 1;
  const removing = amount === 0;

  await db.transaction(async (tx) => {
    const cart = await lockCart(tx as Db, user.id);
    const existing = await tx.select().from(cartItems).where(eq(cartItems.userId, user.id));
    const switching = existing.length > 0 && cart.restaurantId !== restaurant.id;

    if (removing) {
      await tx.delete(cartItems).where(and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dish.id)));
    } else {
      const startsFresh = existing.length === 0 || (switching && change.replace_cart === true);
      const extra = normaliseAllergens([...(startsFresh ? [] : cart.extraAllergens), ...(change.exclude_allergens ?? [])]);
      const who = { diet: user.diet, allergens: normaliseAllergens([...user.allergens, ...extra]) };

      const violations = checkDish(dish, who);
      if (violations.length > 0) {
        throw new RuleError(violations[0]!.rule,
          `${dish.name} was not added: it ${violations.map((v) => v.reason).join(" and ")}.`, 422,
          { dish_id: dish.id, reasons: violations.map((v) => v.reason) });
      }
      if (!restaurant.isOpen) {
        throw new RuleError("RESTAURANT_CLOSED", `${restaurant.name} is closed and cannot take orders.`);
      }
      if (restaurant.city !== user.city) throw outOfArea(restaurant, user);
      if (switching && !change.replace_cart) {
        throw new RuleError("DIFFERENT_RESTAURANT",
          "Your cart has dishes from another restaurant. Ask the user, then retry with replace_cart: true to start over.");
      }
      if (switching) await tx.delete(cartItems).where(eq(cartItems.userId, user.id));

      const current = switching ? 0 : existing.find((i) => i.dishId === dish.id)?.quantity ?? 0;
      const quantity = change.mode === "set" ? amount : current + amount;
      if (quantity > MAX_QUANTITY) {
        throw new RuleError("TOO_MANY", `You can order at most ${MAX_QUANTITY} of one dish.`);
      }
      await tx.insert(cartItems).values({ userId: user.id, dishId: dish.id, quantity })
        .onConflictDoUpdate({ target: [cartItems.userId, cartItems.dishId], set: { quantity } });
      await tx.update(carts).set({ restaurantId: restaurant.id, extraAllergens: extra }).where(eq(carts.userId, user.id));
    }
    await tx.update(carts).set({ version: sql`${carts.version} + 1` }).where(eq(carts.userId, user.id));
  });
  return viewCart(db, user);
}

/** Called inside the order transaction. */
export async function emptyCart(tx: Db, userId: string) {
  await tx.delete(cartItems).where(eq(cartItems.userId, userId));
  await tx.update(carts).set({ restaurantId: null, extraAllergens: [], version: sql`${carts.version} + 1` })
    .where(eq(carts.userId, userId));
}

