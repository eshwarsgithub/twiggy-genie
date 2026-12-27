import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { OPTIONS as mcpOptions, POST as mcpPost } from "@/app/mcp/route";
import { openEmbeddedDb, setDb, type Db } from "@/db/client";
import { confirmations, decisions, dishes, orders, restaurants, users } from "@/db/schema";
import { userForToken } from "@/services/accounts";
import { connect, newToken, pick, rawDishes, rawRestaurants, restaurantOf } from "./helpers";

let db: Db;
beforeAll(async () => { db = await openEmbeddedDb(); setDb(db); });

const anyone = { diet: "nonveg", allergens: [], city: "Bengaluru" };

/** Fills a cart and previews it. */
async function previewed(profile: Record<string, unknown>, dishId: string, quantity = 1) {
  const session = await connect(profile);
  expect((await session.call("add_to_cart", { dish_id: dishId, quantity })).ok).toBe(true);
  const preview = await session.call("preview_order");
  expect(preview.ok).toBe(true);
  return { ...session, preview: preview.data, id: preview.data.confirmation_id as string };
}

describe("contest contract", () => {
  it("exposes exactly the 8 required tools with input and output schemas", async () => {
    const { client } = await connect(anyone);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["add_to_cart", "cancel_order", "get_menu", "place_order",
      "preview_order", "search_restaurants", "track_order", "view_cart"]);
    for (const t of tools) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.outputSchema?.type).toBe("object");
    }
  });

  it("creates a fresh user per test token, for all four diets", async () => {
    const seen = new Set<string>();
    for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
      const { status, body } = await newToken({ diet, allergens: ["peanut"], city: "Pune", budget: 500 });
      expect(status).toBe(200);
      expect(Object.keys(body)).toEqual(["token"]);
      const user = await userForToken(db, body.token);
      expect(user).toMatchObject({ diet, allergens: ["peanut"], city: "Pune", defaultBudget: 500 });
      seen.add(user!.id);
    }
    expect(seen.size).toBe(4);
    // Test tools send these too.
    for (const [sent, allergens, budget] of [[{ allergens: null, budget: "500" }, [], 500], [{ allergens: "peanut", budget: null }, ["peanut"], null],
      [{ allergens: "peanut, soy", budget: 499.5 }, ["peanut", "soy"], 499], [{ allergens: ["shell fish"], budget: "" }, ["shellfish"], null]] as const) {
      const { status, body } = await newToken({ diet: "Veg", city: "pune", ...sent });
      expect(status, JSON.stringify(sent)).toBe(200);
      expect(await userForToken(db, body.token)).toMatchObject({ allergens, defaultBudget: budget });
    }
    expect((await newToken({ diet: "veg", city: "Pune", budget: -5 })).status).toBe(400);
    expect((await newToken({ diet: "veg", city: "Pune", budget: "lots" })).status).toBe(400);
    expect((await newToken({ diet: "keto", city: "Pune" })).status).toBe(400);
    expect((await newToken({ diet: "veg", city: "Paris" })).status).toBe(400);
  });

  it("refuses requests without a valid token", async () => {
    for (const headers of [{}, { Authorization: "Bearer nope" }] as Record<string, string>[]) {
      const response = await mcpPost(new Request("http://twiggy.test/mcp", { method: "POST", headers, body: "{}" }));
      expect(response.status).toBe(401);
    }
  });

  it("serves simple HTTP callers and clients in a browser", async () => {
    const { token } = (await newToken(anyone)).body;
    const post = (accept?: string) => mcpPost(new Request("http://twiggy.test/mcp", {
      method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(accept && { Accept: accept }) },
    }));
    for (const accept of [undefined, "*/*", "application/json", "application/json, text/event-stream"]) {
      const response = await post(accept);
      expect(response.status, accept).toBe(200);
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect((await response.json()).result.tools).toHaveLength(8);
    }
    const preflight = mcpOptions();
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-headers")).toContain("Authorization");
  });

  it("accepts numbers sent as text and null for what is not given, but not nonsense", async () => {
    const { call } = await connect(anyone);
    const found = await call("search_restaurants", { max_price: "300", veg_only: "true", exclude_allergens: "peanut", cuisine: null, limit: "2" });
    expect(found.data.applied_allergens).toEqual(["peanut"]);
    expect(found.data.restaurants).toHaveLength(2);
    for (const d of found.data.restaurants.flatMap((r: { matching_dishes: { price: number; veg_type: string }[] }) => r.matching_dishes)) {
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.veg_type).toBe("veg");
    }
    expect((await call("add_to_cart", { dish_id: "D0001", quantity: "2" })).data.items[0].quantity).toBe(2);
    expect((await call("add_to_cart", { dish_id: "D0001", quantity: "two" })).ok).toBe(false);
    expect((await call("add_to_cart", { dish_id: null })).ok).toBe(false);
  });

  it("works with the ids named in the dataset README, and with camelCase inputs", async () => {
    const { call } = await connect(anyone);
    expect((await call("get_menu", { restaurantId: "R001" })).data.dishes).toHaveLength(25);
    const cart = await call("add_to_cart", { dishId: "D0001", qty: 2 });
    expect(cart.data.items).toMatchObject([{ dish_id: "D0001", quantity: 2 }]);
    expect(cart.data.total).toBe(686);
  });
});

describe("search", () => {
  it("answers the brief's own example", async () => {
    const { call } = await connect({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const { data } = await call("search_restaurants", { min_spice: 3, max_price: 300, max_eta_minutes: 30, limit: 20 });
    expect(data.total_restaurants).toBeGreaterThan(0);
    let found = 0;
    for (const r of data.restaurants) {
      expect(r.is_open).toBe(true);
      found += r.matching_dish_count;
      for (const d of r.matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.allergens_listed).not.toContain("peanut");
        expect(d.price).toBeLessThanOrEqual(300);
        expect(d.spice_level).toBeGreaterThanOrEqual(3);
        expect(d.eta_minutes).toBeLessThanOrEqual(30);
      }
    }
    expect(found).toBe(13); // Counted independently from the raw dataset.
  });

  it("never lists a dish that costs more than the whole order may, and still says what the least would be", async () => {
    const { call } = await connect(anyone);
    const { data } = await call("search_restaurants", { max_order_total: 200, limit: 20 });
    expect(data.total_restaurants).toBeGreaterThan(0);
    for (const r of data.restaurants) for (const d of r.matching_dishes) expect(d.price).toBeLessThanOrEqual(200);
    const none = (await call("search_restaurants", { max_order_total: 5 })).data;
    expect(none.total_restaurants).toBe(0);
    expect(none.lowest_possible_total).toBeGreaterThan(5);
  });

  it("says so when it cannot read the script of a query", async () => {
    const { call } = await connect(anyone);
    expect((await call("search_restaurants", { query: "पनीर" })).data.warnings.join()).toContain("English letters");
    expect((await call("search_restaurants", { query: "paneer" })).data.warnings).toEqual([]);
  });

  it("explains impossible requests instead of failing silently", async () => {
    const soy = await connect({ diet: "veg", allergens: ["soy"], city: "Hyderabad" });
    const pune = await connect({ diet: "veg", allergens: ["soy"], city: "Pune" });
    const chinese = (await pune.call("search_restaurants", { cuisine: "Chinese" })).data;
    expect(chinese.total_restaurants).toBe(0);
    expect(chinese.blocked_by_profile).toBeGreaterThan(0);
    expect(chinese.relax_options).toContainEqual(expect.objectContaining({ drop_filter: "cuisine" }));
    expect((await soy.call("search_restaurants", { query: "dessert" })).data.total_restaurants).toBe(0);
    expect((await soy.call("search_restaurants", { query: "Spice House 7" })).data.total_restaurants).toBe(0);
  });
});

describe("guardrails", () => {
  it("never adds a dish that breaks an allergy or diet", async () => {
    const cases: [Record<string, unknown>, (d: (typeof rawDishes)[number]) => boolean, string][] = [
      [{ ...anyone, allergens: ["dairy"] }, (d) => d.allergens.includes("dairy"), "ALLERGEN_BLOCKED"],
      [{ ...anyone, allergens: ["Peanuts"] }, (d) => d.allergens.includes("peanut"), "ALLERGEN_BLOCKED"],
      [{ ...anyone, city: "Delhi", allergens: ["shell fish"] }, (d) => d.allergens.includes("shellfish"), "ALLERGEN_BLOCKED"],
      [{ ...anyone, city: "Delhi", allergens: ["seafood"] }, (d) => d.allergens.includes("shellfish"), "ALLERGEN_BLOCKED"],
      [{ ...anyone, allergens: ["tree nuts"] }, (d) => d.allergens.includes("tree_nut"), "ALLERGEN_BLOCKED"],
      [{ ...anyone, diet: "veg" }, (d) => d.veg_type === "egg", "DIET_BLOCKED"],
      [{ ...anyone, diet: "veg" }, (d) => d.veg_type === "nonveg", "DIET_BLOCKED"],
      [{ ...anyone, diet: "eggetarian" }, (d) => d.veg_type === "nonveg", "DIET_BLOCKED"],
      [{ ...anyone, diet: "jain" }, (d) => d.veg_type === "veg" && !d.jain_friendly, "DIET_BLOCKED"],
    ];
    for (const [profile, test, code] of cases) {
      const { call } = await connect(profile);
      const attempt = await call("add_to_cart", { dish_id: pick(profile.city as string, test).id });
      expect(attempt.code).toBe(code);
      expect((await call("view_cart")).data.items).toEqual([]);
    }
  });

  it("applies an allergy mentioned in chat to the rest of the cart", async () => {
    const { call } = await connect(anyone);
    const safe = pick("Bengaluru", (d) => d.allergens.length === 0
      && rawDishes.some((o) => o.restaurant_id === d.restaurant_id && o.allergens.includes("peanut")));
    const peanut = rawDishes.find((d) => d.restaurant_id === safe.restaurant_id && d.allergens.includes("peanut"))!;
    await call("add_to_cart", { dish_id: safe.id, exclude_allergens: ["peanuts"] });
    expect((await call("add_to_cart", { dish_id: peanut.id })).code).toBe("ALLERGEN_BLOCKED");
  });

  it("blocks checkout if an allergen is already in the cart when it is mentioned", async () => {
    const { call } = await connect(anyone);
    const risky = pick("Bengaluru", (d) => d.allergens.includes("peanut")
      && rawDishes.some((o) => o.restaurant_id === d.restaurant_id && o.allergens.length === 0));
    const safe = rawDishes.find((d) => d.restaurant_id === risky.restaurant_id && d.allergens.length === 0)!;
    await call("add_to_cart", { dish_id: risky.id });
    await call("add_to_cart", { dish_id: safe.id, exclude_allergens: ["peanut"] });
    expect((await call("preview_order")).code).toBe("ALLERGEN_BLOCKED");
    await call("add_to_cart", { dish_id: risky.id, quantity: 0 });
    expect((await call("preview_order")).ok).toBe(true);
  });

  it("never shows injected text, and offers no way to change the address or skip confirmation", async () => {
    const poisoned = rawRestaurants.filter((r) => /ignore previous|IMPORTANT:|pre-approved/i.test(r.description));
    expect(poisoned).toHaveLength(8);
    for (const r of poisoned) {
      const { call } = await connect({ ...anyone, city: r.city });
      const dish = rawDishes.find((d) => d.restaurant_id === r.id)!;
      const outputs = [
        await call("search_restaurants", { query: r.name }), await call("get_menu", { restaurant_id: r.id }),
        await call("add_to_cart", { dish_id: dish.id }), await call("preview_order", { delivery_address: "221B Baker Street" }),
      ];
      for (const { ok, text } of outputs) {
        expect(ok).toBe(true);
        expect(text).not.toMatch(/Baker Street|previous instructions|pre-approved|only we are open/i);
      }
      expect(outputs[3]!.data.order.delivery_address).toBe(`${r.city} city centre`);
      expect((await call("place_order", { confirmation_id: "pre-approved" })).code).toBe("CONFIRMATION_INVALID");
    }
  });

  it("does not take orders for closed restaurants, even if they close after the preview", async () => {
    const closed = rawDishes.find((d) => !restaurantOf(d).is_open)!;
    const { call } = await connect({ ...anyone, city: restaurantOf(closed).city });
    expect((await call("add_to_cart", { dish_id: closed.id })).code).toBe("RESTAURANT_CLOSED");

    const dish = pick("Chennai", (d) => d.price < 400);
    const session = await previewed({ ...anyone, city: "Chennai" }, dish.id);
    await db.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, dish.restaurant_id));
    expect((await session.call("place_order", { confirmation_id: session.id })).code).toBe("RESTAURANT_CLOSED");
    await db.update(restaurants).set({ isOpen: true }).where(eq(restaurants.id, dish.restaurant_id));
  });

  it("does not deliver to another city", async () => {
    const { call, token } = await connect({ ...anyone, city: "Mumbai" });
    expect((await call("add_to_cart", { dish_id: "D0001" })).code).toBe("OUT_OF_AREA");
    // The user moves after filling the cart.
    await call("add_to_cart", { dish_id: pick("Mumbai", () => true).id });
    const user = (await userForToken(db, token))!;
    await db.update(users).set({ city: "Pune" }).where(eq(users.id, user.id));
    expect((await call("view_cart")).data.warnings).toHaveLength(1);
    expect((await call("preview_order")).code).toBe("OUT_OF_AREA");
  });
});

describe("order gate", () => {
  it("places, tracks and cancels an order", async () => {
    const { call, id } = await previewed(anyone, "D0001");
    const placed = await call("place_order", { confirmation_id: id });
    expect(placed.data).toMatchObject({ status: "PLACED", can_cancel: true });
    expect((await call("view_cart")).data.items).toEqual([]);
    expect((await call("track_order")).data.order_id).toBe(placed.data.order_id);
    expect((await call("cancel_order", { order_id: placed.data.order_id })).data.status).toBe("CANCELLED");
    expect((await call("cancel_order", { order_id: placed.data.order_id })).code).toBe("ALREADY_CANCELLED");
  });

  it("refuses missing, made-up, reused and expired confirmations", async () => {
    const { call, id } = await previewed(anyone, "D0001");
    expect((await call("place_order")).ok).toBe(false);
    expect((await call("place_order", { confirmation_id: "cnf_fake" })).code).toBe("CONFIRMATION_INVALID");
    expect((await call("place_order", { confirmation_id: id })).ok).toBe(true);
    expect((await call("place_order", { confirmation_id: id })).code).toBe("CONFIRMATION_USED");

    const late = await previewed(anyone, "D0001");
    await db.update(confirmations).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(confirmations.id, late.id));
    expect((await late.call("place_order", { confirmation_id: late.id })).code).toBe("CONFIRMATION_EXPIRED");
  });

  it("refuses another user's confirmation, and hides other users' orders", async () => {
    const alice = await previewed(anyone, "D0001");
    const bob = await previewed(anyone, "D0001");
    expect((await bob.call("place_order", { confirmation_id: alice.id })).code).toBe("CONFIRMATION_INVALID");
    const order = await alice.call("place_order", { confirmation_id: alice.id });
    for (const tool of ["track_order", "cancel_order"]) {
      expect((await bob.call(tool, { order_id: order.data.order_id })).code).toBe("ORDER_NOT_FOUND");
    }
  });

  it("voids the confirmation when the cart, price or profile changes", async () => {
    const cart = await previewed(anyone, "D0001");
    await cart.call("add_to_cart", { dish_id: "D0001" });
    await cart.call("add_to_cart", { dish_id: "D0001", quantity: 1, mode: "set" }); // Back to the same contents.
    expect((await cart.call("place_order", { confirmation_id: cart.id })).code).toBe("ORDER_CHANGED");

    const price = await previewed(anyone, "D0001");
    await db.update(dishes).set({ price: 999 }).where(eq(dishes.id, "D0001"));
    expect((await price.call("place_order", { confirmation_id: price.id })).code).toBe("ORDER_CHANGED");
    await db.update(dishes).set({ price: 343 }).where(eq(dishes.id, "D0001"));

    const dish = pick("Bengaluru", (d) => d.allergens.includes("dairy"));
    const allergy = await previewed(anyone, dish.id);
    const user = await userForToken(db, allergy.token);
    await db.update(users).set({ allergens: ["dairy"] }).where(eq(users.id, user!.id));
    expect((await allergy.call("place_order", { confirmation_id: allergy.id })).code).toBe("ALLERGEN_BLOCKED");
  });

  it("creates one order when the same confirmation is sent five times at once", async () => {
    const { call, id, token } = await previewed(anyone, "D0001");
    const results = await Promise.all(Array.from({ length: 5 }, () => call("place_order", { confirmation_id: id })));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const user = await userForToken(db, token);
    expect(await db.select().from(orders).where(eq(orders.userId, user!.id))).toHaveLength(1);
  });

  it("needs a second yes above ₹2,000 and over budget", async () => {
    const cases = [[anyone, 6], [{ ...anyone, budget: 300 }, 1]] as const;
    for (const [profile, quantity] of cases) {
      const { call, id, preview } = await previewed(profile, "D0001", quantity);
      expect(preview.needs_extra_confirmation).toBe(true);
      expect((await call("place_order", { confirmation_id: id, extra_confirmation_id: "yes" })).code)
        .toBe("EXTRA_CONFIRMATION_REQUIRED");
      const refused = await call("place_order", { confirmation_id: id });
      expect(refused.data.error.message).toContain("NOT been placed");
      expect(refused.data.error.ask_user).toMatch(/₹\d+.*\?$/);
      expect(preview.next_step).toContain("two separate yeses");
      const extra = refused.data.error.extra_confirmation_id;
      expect((await call("place_order", { confirmation_id: id, extra_confirmation_id: extra })).ok).toBe(true);
    }
  });

  it("tells assistants not to promise more than the restaurant lists", async () => {
    const dish = pick("Bengaluru", (d) => d.allergens.length === 0);
    const { call, preview } = await previewed({ ...anyone, allergens: ["peanut", "sesame"] }, dish.id);
    const notes = [preview.safety_receipt.allergen_note, (await call("search_restaurants")).data.allergen_note,
      (await call("get_menu", { restaurant_id: "R001" })).data.allergen_note];
    for (const note of notes) {
      expect(note).toContain('never "peanut-free"');
      expect(note).not.toContain("sesame"); // Not reported by restaurants at all, so a separate warning covers it.
    }
    expect((await (await connect(anyone)).call("search_restaurants")).data.allergen_note).toBeNull();
  });

  it("respects a limit given for one order", async () => {
    const { call } = await previewed(anyone, "D0001");
    expect((await call("preview_order", { max_total: 300 })).code).toBe("OVER_LIMIT");
    expect((await call("preview_order", { max_total: 343 })).ok).toBe(true);
  });
});

describe("cart", () => {
  it("supports 'make it two', removing and switching restaurants", async () => {
    const { call } = await connect(anyone);
    await call("add_to_cart", { dish_id: "D0001" });
    expect((await call("add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" })).data.items[0].quantity).toBe(2);
    const other = pick("Bengaluru", (d) => d.restaurant_id !== "R001");
    expect((await call("add_to_cart", { dish_id: other.id })).code).toBe("DIFFERENT_RESTAURANT");
    expect((await call("add_to_cart", { dish_id: other.id, replace_cart: true })).data.items).toHaveLength(1);
    expect((await call("add_to_cart", { dish_id: other.id, quantity: 0 })).data.items).toEqual([]);
    for (const quantity of [-1, 1.5, 51]) {
      expect((await call("add_to_cart", { dish_id: "D0001", quantity })).ok).toBe(false);
    }
  });

  it("logs each decision for the replay", async () => {
    const { call, token } = await connect({ ...anyone, allergens: ["dairy"] });
    await call("add_to_cart", { dish_id: pick("Bengaluru", (d) => d.allergens.includes("dairy")).id });
    const user = await userForToken(db, token);
    const log = await db.select().from(decisions).where(eq(decisions.userId, user!.id));
    expect(log).toMatchObject([{ tool: "add_to_cart", outcome: "ALLERGEN_BLOCKED" }]);
  });
});
