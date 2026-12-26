import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { RuleError } from "@/core/errors";
import { orderProgress } from "@/core/lifecycle";
import { allergenNote, checkDish, extraConfirmationReasons } from "@/core/policy";
import type { OrderQuote } from "@/core/types";
import type { Db } from "@/db/client";
import { confirmations, orders, users } from "@/db/schema";
import type { User } from "./accounts";
import { emptyCart, loadCart, lockCart, quoteCart, type LoadedCart } from "./cart";
import { allergenWarnings } from "./catalogue";

const CONFIRMATION_MINUTES = 10;
const newId = (prefix: string) => `${prefix}_${randomBytes(12).toString("base64url")}`;

/** Every rule an order must pass. Runs at preview and again, on fresh data, when ordering. */
function checkedQuote(cart: LoadedCart, user: User): OrderQuote {
  const { restaurant } = cart;
  if (!restaurant || cart.lines.length === 0) throw new RuleError("CART_EMPTY", "Your cart is empty.");
  if (!restaurant.isOpen) throw new RuleError("RESTAURANT_CLOSED", `${restaurant.name} is closed and cannot take orders.`);
  if (restaurant.city !== user.city) {
    throw new RuleError("OUT_OF_AREA", `${restaurant.name} is in ${restaurant.city} and cannot deliver to ${user.city}.`);
  }
  for (const { dish } of cart.lines) {
    const violations = checkDish(dish, cart.who);
    if (violations.length > 0) {
      throw new RuleError(violations[0]!.rule,
        `${dish.name} must be removed: it ${violations.map((v) => v.reason).join(" and ")}.`, 422, { dish_id: dish.id });
    }
  }
  return quoteCart(cart, restaurant, user);
}

/** Ties a confirmation to one exact order. Any change to the cart, price, address or rules changes it. */
function fingerprint(cart: LoadedCart, quote: OrderQuote) {
  return createHash("sha256").update(JSON.stringify([cart.version, cart.who, quote])).digest("hex");
}

export async function previewOrder(db: Db, user: User, maxTotal?: number) {
  const cart = await loadCart(db, user);
  const quote = checkedQuote(cart, user);
  if (maxTotal !== undefined && quote.total > maxTotal) {
    throw new RuleError("OVER_LIMIT", `The total of ₹${quote.total} is over the limit of ₹${maxTotal} for this order.`, 422,
      { total: quote.total, max_total: maxTotal });
  }
  const id = newId("cnf");
  const expiresAt = new Date(Date.now() + CONFIRMATION_MINUTES * 60_000);
  const reasons = extraConfirmationReasons(quote.total, user.defaultBudget);
  await db.insert(confirmations).values({
    id, userId: user.id, fingerprint: fingerprint(cart, quote), extraReasons: reasons, expiresAt,
  });

  return {
    confirmation_id: id,
    expires_at: expiresAt.toISOString(),
    order: quote,
    safety_receipt: {
      diet: cart.who.diet,
      allergens_avoided: cart.who.allergens,
      dishes: quote.items.map((item) => ({
        dish_id: item.dish_id,
        name: item.name,
        allergens_listed: item.allergens_listed.length > 0 ? item.allergens_listed.join(", ") : "none listed",
      })),
      allergen_note: allergenNote(cart.who.allergens),
      warnings: allergenWarnings(cart.who.allergens),
    },
    needs_extra_confirmation: reasons.length > 0,
    extra_confirmation_reasons: reasons,
    next_step: reasons.length > 0
      ? `Show this order to the user and tell them: ${reasons.join(" ")} It needs two separate yeses. After the first, call place_order; `
        + "it will be refused with a question to ask. Ask it and wait for the user's next message before trying again."
      : "Show this order to the user. Call place_order only after they clearly say yes.",
  };
}

/** The order gate. All checks and the order itself happen in one transaction. */
export async function placeOrder(db: Db, user: User, confirmationId: string, extraConfirmationId?: string) {
  const outcome = await db.transaction(async (tx) => {
    const cartLock = await lockCart(tx as Db, user.id);
    const [confirmation] = await tx.select().from(confirmations)
      .where(and(eq(confirmations.id, confirmationId), eq(confirmations.userId, user.id))).for("update");
    if (!confirmation) {
      throw new RuleError("CONFIRMATION_INVALID", "That confirmation id is not valid. Call preview_order first.");
    }
    if (confirmation.usedAt) {
      throw new RuleError("CONFIRMATION_USED", "That confirmation id has already been used to place an order.");
    }
    if (confirmation.expiresAt <= new Date()) {
      throw new RuleError("CONFIRMATION_EXPIRED", "That confirmation has expired. Call preview_order again.");
    }

    // Read everything again: the profile, cart, prices or opening status may have changed since the preview.
    const [freshUser] = await tx.select().from(users).where(eq(users.id, user.id));
    const cart = await loadCart(tx as Db, freshUser!);
    if (cartLock.version !== cart.version) throw new Error("Cart changed while locked");
    const quote = checkedQuote(cart, freshUser!);
    if (fingerprint(cart, quote) !== confirmation.fingerprint) {
      throw new RuleError("ORDER_CHANGED", "The order changed after the preview. Call preview_order again and show it to the user.");
    }

    if (confirmation.extraReasons.length > 0
      && (!confirmation.extraConfirmationId || extraConfirmationId !== confirmation.extraConfirmationId)) {
      const id = confirmation.extraConfirmationId ?? newId("xcf");
      await tx.update(confirmations).set({ extraConfirmationId: id }).where(eq(confirmations.id, confirmation.id));
      return { needsExtra: { id, reasons: confirmation.extraReasons } };
    }

    const placedAt = new Date();
    const [order] = await tx.insert(orders).values({
      id: newId("ord"), userId: user.id, confirmationId: confirmation.id, restaurantId: quote.restaurant_id,
      quote, total: quote.total, placedAt,
    }).returning();
    await tx.update(confirmations).set({ usedAt: placedAt }).where(eq(confirmations.id, confirmation.id));
    await emptyCart(tx as Db, user.id);
    return { order: order! };
  });

  // Thrown after the transaction so that the extra confirmation id is saved.
  if (outcome.needsExtra) {
    throw new RuleError("EXTRA_CONFIRMATION_REQUIRED",
      `${outcome.needsExtra.reasons.join(" ")} Ask the user again: their first yes does not cover this. The order has NOT been placed. `
      + "Stop now, send the user ask_user, and wait for their next message. Only if that is a yes, call place_order with this extra_confirmation_id.", 409,
      { ask_user: `${outcome.needsExtra.reasons.join(" ")} Do you still want me to order it?`, extra_confirmation_id: outcome.needsExtra.id });
  }
  return describeOrder(outcome.order!);
}

function describeOrder(order: typeof orders.$inferSelect) {
  const progress = orderProgress(order.placedAt, order.cancelledAt, new Date());
  return {
    order_id: order.id,
    status: progress.status,
    can_cancel: progress.canCancel,
    placed_at: order.placedAt.toISOString(),
    order: order.quote,
    history: progress.history,
  };
}

export async function trackOrder(db: Db, user: User, orderId?: string) {
  const [order] = await db.select().from(orders)
    .where(and(eq(orders.userId, user.id), orderId ? eq(orders.id, orderId) : undefined))
    .orderBy(desc(orders.placedAt)).limit(1);
  if (!order) throw new RuleError("ORDER_NOT_FOUND", orderId ? "You have no order with that id." : "You have no orders yet.", 404);
  return describeOrder(order);
}

export async function listOrders(db: Db, user: User) {
  const rows = await db.select().from(orders).where(eq(orders.userId, user.id)).orderBy(desc(orders.placedAt)).limit(50);
  return rows.map(describeOrder);
}

export async function cancelOrder(db: Db, user: User, orderId: string) {
  const current = await trackOrder(db, user, orderId);
  if (current.status === "CANCELLED") throw new RuleError("ALREADY_CANCELLED", "This order is already cancelled.");
  if (!current.can_cancel) {
    throw new RuleError("TOO_LATE_TO_CANCEL", `This order is ${current.status} and can no longer be cancelled.`);
  }
  const [order] = await db.update(orders).set({ cancelledAt: new Date() })
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id), isNull(orders.cancelledAt))).returning();
  if (!order) throw new RuleError("ALREADY_CANCELLED", "This order is already cancelled.");
  return describeOrder(order);
}
