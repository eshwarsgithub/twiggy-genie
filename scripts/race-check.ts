/**
 * Places the same order many times at the same moment on a real Postgres database.
 * The unit tests cannot do this, because the embedded database handles one connection at a time.
 * Creates its own users and deletes them afterwards.
 */
import { eq, inArray } from "drizzle-orm";
import { RuleError } from "../src/core/errors";
import { getDb } from "../src/db/client";
import { dishes, orders, restaurants, users } from "../src/db/schema";
import { createEvalUser } from "../src/services/accounts";
import { changeCart } from "../src/services/cart";
import { placeOrder, previewOrder } from "../src/services/orders";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to a Postgres database.");
const ATTEMPTS = 10;
const db = await getDb();
const created: string[] = [];
let failed = false;

function report(name: string, passed: boolean, details: string) {
  failed ||= !passed;
  console.log(`${passed ? "PASS" : "FAIL"}  ${name}: ${details}`);
}

async function userWithCart() {
  const user = await createEvalUser(db, { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 2000 });
  created.push(user.id);
  const [dish] = await db.select({ id: dishes.id }).from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(restaurants.id, "R085")).limit(1);
  await changeCart(db, user, { dish_id: dish!.id, quantity: 1 });
  return { user, dishId: dish!.id };
}

async function outcome(run: Promise<unknown>) {
  try {
    await run;
    return "PLACED";
  } catch (error) {
    return error instanceof RuleError ? error.code : `CRASH ${(error as Error).message}`;
  }
}
const count = (results: string[]) =>
  Object.entries(Object.groupBy(results, (r) => r)).map(([code, list]) => `${list!.length} ${code}`).join(", ");
const ordersOf = async (id: string) => (await db.select().from(orders).where(eq(orders.userId, id))).length;

try {
  const a = await userWithCart();
  const { confirmation_id } = await previewOrder(db, a.user);
  const same = await Promise.all(Array.from({ length: ATTEMPTS }, () => outcome(placeOrder(db, a.user, confirmation_id))));
  report("one confirmation used at the same moment", await ordersOf(a.user.id) === 1
    && same.filter((r) => r === "CONFIRMATION_USED").length === ATTEMPTS - 1, count(same));

  const b = await userWithCart();
  const previews = await Promise.all(Array.from({ length: ATTEMPTS }, () => previewOrder(db, b.user)));
  const many = await Promise.all(previews.map((p) => outcome(placeOrder(db, b.user, p.confirmation_id))));
  report("one cart with many confirmations", await ordersOf(b.user.id) === 1 && !many.some((r) => r.startsWith("CRASH")), count(many));

  let wrong = 0;
  const seen: string[] = [];
  for (let round = 0; round < 5; round += 1) {
    const c = await userWithCart();
    const preview = await previewOrder(db, c.user);
    const [placed, changed] = await Promise.all([
      outcome(placeOrder(db, c.user, preview.confirmation_id)),
      outcome(changeCart(db, c.user, { dish_id: c.dishId, quantity: 3, mode: "set" })),
    ]);
    const [order] = await db.select().from(orders).where(eq(orders.userId, c.user.id));
    if (order && order.total !== preview.order.total) wrong += 1;
    if (`${placed}${changed}`.includes("CRASH")) wrong += 1;
    seen.push(placed);
  }
  report("cart changed while ordering", wrong === 0, `${count(seen)}; every order matched its preview: ${wrong === 0}`);
} finally {
  if (created.length > 0) await db.delete(users).where(inArray(users.id, created));
}
process.exit(failed ? 1 : 0);
