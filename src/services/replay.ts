import { and, asc, desc, eq, gt, lt, lte, ne } from "drizzle-orm";
import { RuleError } from "@/core/errors";
import { checkDish, extraConfirmationReasons, normaliseAllergens, parseDiet } from "@/core/policy";
import type { Db } from "@/db/client";
import { decisions, orders } from "@/db/schema";
import type { User } from "./accounts";

const MAX_STEPS = 60;

/**
 * How an order came to be: every tool call since the previous order, and what the rules said.
 * `whatIf` checks the same dishes against other rules, for example "what if I were allergic to dairy?".
 */
export async function replayOrder(db: Db, user: User, orderId: string, whatIf: { diet?: string; allergens?: string[]; budget?: number }) {
  const [order] = await db.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.userId, user.id)));
  if (!order) throw new RuleError("ORDER_NOT_FOUND", "You have no order with that id.", 404);
  const [previous] = await db.select({ placedAt: orders.placedAt }).from(orders)
    .where(and(eq(orders.userId, user.id), lt(orders.placedAt, order.placedAt)))
    .orderBy(desc(orders.placedAt)).limit(1);

  // The log entry for place_order is written just after the order itself.
  const until = new Date(order.placedAt.getTime() + 5000);
  const steps = await db.select().from(decisions)
    // Genie looks at the cart before every reply, which says nothing about how the order came to be.
    .where(and(eq(decisions.userId, user.id), ne(decisions.tool, "view_cart"), lte(decisions.createdAt, until),
      previous ? gt(decisions.createdAt, new Date(previous.placedAt.getTime() + 5000)) : undefined))
    .orderBy(asc(decisions.createdAt)).limit(MAX_STEPS);

  const diet = whatIf.diet === undefined ? user.diet : parseDiet(whatIf.diet);
  if (!diet) throw new RuleError("INVALID_DIET", "That diet is not known.", 400);
  const who = { diet, allergens: normaliseAllergens(whatIf.allergens ?? user.allergens) };
  const dishes = order.quote.items.map((item) => ({
    dish_id: item.dish_id, name: item.name, quantity: item.quantity, allergens_listed: item.allergens_listed,
    problems: checkDish({
      name: item.name, vegType: item.veg_type, jainFriendly: item.jain_friendly, allergens: item.allergens_listed,
    }, who).map((v) => v.reason),
  }));

  return {
    order_id: order.id, restaurant_name: order.quote.restaurant_name, total: order.total, placed_at: order.placedAt.toISOString(),
    steps: steps.map((s) => ({
      tool: s.tool, outcome: s.outcome, summary: s.summary ?? "", input: s.input, at: s.createdAt.toISOString(), duration_ms: s.durationMs,
    })),
    check: {
      ...who, dishes,
      allowed: dishes.every((d) => d.problems.length === 0),
      second_yes_reasons: extraConfirmationReasons(order.total, whatIf.budget ?? user.defaultBudget),
    },
  };
}
