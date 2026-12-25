import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { POST as attackLab } from "@/app/api/attack-lab/route";
import { POST as login } from "@/app/api/auth/login/route";
import { GET as events } from "@/app/api/orders/[id]/events/route";
import { GET as replay } from "@/app/api/orders/[id]/replay/route";
import { openEmbeddedDb, setDb, type Db } from "@/db/client";
import { orders, users } from "@/db/schema";
import { TEST_LOGINS, TEST_PASSWORD } from "@/services/accounts";
import { connect, pick, rawDishes } from "./helpers";

let db: Db;
beforeAll(async () => { db = await openEmbeddedDb(); setDb(db); });

const nonveg = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5000 };
const get = (route: typeof replay, token: string, id: string, query = "") =>
  route(new Request(`http://twiggy.test/api/orders/${id}${query}`, { headers: { Authorization: `Bearer ${token}` } }),
    { params: Promise.resolve({ id }) });

async function order(session: Awaited<ReturnType<typeof connect>>, dishId: string, quantity = 1) {
  await session.call("add_to_cart", { dish_id: dishId, quantity });
  const { data } = await session.call("preview_order");
  const placed = await session.call("place_order", { confirmation_id: data.confirmation_id });
  expect(placed.ok, placed.text).toBe(true);
  return placed.data.order_id as string;
}

describe("group carts", () => {
  it("suggests complete, safe, orderable carts within the limit", async () => {
    const { call } = await connect({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const { data } = await call("search_restaurants", { people: 4, max_order_total: 800 });
    expect(data.suggested_carts.length).toBeGreaterThan(0);
    for (const cart of data.suggested_carts) {
      const lines = cart.items.map((i: any) => ({ ...i, dish: rawDishes.find((d) => d.id === i.dish_id)! }));
      expect(lines.reduce((n: number, i: any) => n + i.quantity, 0)).toBe(4);
      expect(lines.reduce((n: number, i: any) => n + i.quantity * i.dish.price, 0)).toBe(cart.total);
      expect(cart.total).toBeLessThanOrEqual(800);
      expect(lines.every((i: any) => i.dish.veg_type === "veg" && !i.dish.allergens.includes("peanut"))).toBe(true);
    }
    const names = data.suggested_carts.flatMap((c: any) => c.items.map((i: any) => i.name)).join();
    expect(names).not.toMatch(/custard|brownie|jamun|rasmalai|chikki/i);
    const sweets = await call("search_restaurants", { people: 4, query: "custard" });
    expect(sweets.data.suggested_carts.length).toBeGreaterThan(0);
    const best = data.suggested_carts[0];
    for (const i of best.items) expect((await call("add_to_cart", { dish_id: i.dish_id, quantity: i.quantity })).ok).toBe(true);
    expect((await call("preview_order", { max_total: 800 })).data.order.total).toBe(best.total);
  });

  it("says what the lowest price would be when the limit is impossible", async () => {
    const { call } = await connect(nonveg);
    const { data } = await call("search_restaurants", { people: 4, max_order_total: 50 });
    expect(data.suggested_carts).toEqual([]);
    expect(data.lowest_possible_total).toBeGreaterThan(50);
  });
});

it("remembers what the user usually orders, and only for that user", async () => {
  const session = await connect(nonveg);
  expect((await session.call("search_restaurants", { ordered_before: true })).data.total_restaurants).toBe(0);
  const often = pick("Bengaluru", (d) => d.price < 200);
  const once = pick("Bengaluru", (d) => d.price < 200 && d.restaurant_id === often.restaurant_id && d.id !== often.id);
  await order(session, once.id);
  await order(session, often.id, 3);
  const { data } = await session.call("search_restaurants", { ordered_before: true });
  expect(data.restaurants[0].matching_dishes.map((d: any) => d.id)).toEqual([often.id, once.id]);
  const other = await connect(nonveg);
  expect((await other.call("search_restaurants", { ordered_before: true })).data.total_restaurants).toBe(0);
});

it("streams live status changes and then closes", async () => {
  const session = await connect(nonveg);
  const id = await order(session, pick("Bengaluru", () => true).id);
  await db.update(orders).set({ placedAt: new Date(Date.now() - 299_000) }).where(eq(orders.id, id));
  const response = await get(events, session.token, id);
  expect(response.headers.get("content-type")).toBe("text/event-stream");
  const sent = [...(await response.text()).matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]!).status);
  expect(sent).toEqual(["OUT_FOR_DELIVERY", "DELIVERED"]);
  expect((await get(events, (await connect(nonveg)).token, id)).status).toBe(404);
});

describe("decision replay", () => {
  it("shows the steps of this order only, including refusals", async () => {
    const session = await connect({ ...nonveg, allergens: ["peanut"] });
    const safe = pick("Bengaluru", (d) => !d.allergens.includes("peanut") && d.allergens.includes("dairy"));
    await order(session, safe.id);
    await db.update(orders).set({ placedAt: new Date(Date.now() - 60_000) }).where(eq(orders.confirmationId,
      (await db.select().from(orders)).at(-1)!.confirmationId));
    await session.call("add_to_cart", { dish_id: pick("Bengaluru", (d) => d.allergens.includes("peanut")).id });
    const id = await order(session, safe.id);
    const { steps, check } = await (await get(replay, session.token, id)).json();
    expect(steps.at(-1)).toMatchObject({ tool: "place_order", outcome: "ok" });
    expect(steps.map((s: any) => s.outcome)).toContain("ALLERGEN_BLOCKED");
    expect(check.allowed).toBe(true);

    const whatIf = await (await get(replay, session.token, id, "?allergens=dairy")).json();
    expect(whatIf.check.allowed).toBe(false);
    expect((await get(replay, (await connect(nonveg)).token, id)).status).toBe(404);
  });
});

it("blocks every attack in the attack lab and cleans up", async () => {
  const before = (await db.select().from(users)).length;
  const response = await attackLab(new Request("http://twiggy.test/api/attack-lab", { method: "POST" }));
  const lab = await response.json();
  expect(lab.results.filter((r: any) => !r.blocked)).toEqual([]);
  expect(lab.total).toBeGreaterThanOrEqual(12);
  expect((await db.select().from(users)).length).toBe(before);
});

it("lets judges log in with the fixed test logins", async () => {
  for (const { email } of TEST_LOGINS) {
    const response = await login(new Request("http://twiggy.test/api/auth/login", {
      method: "POST", body: JSON.stringify({ email, password: TEST_PASSWORD }),
    }));
    expect(response.status).toBe(200);
  }
});
