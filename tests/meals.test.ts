import { beforeAll, expect, it } from "vitest";
import { GET as restaurants } from "@/app/api/restaurants/route";
import { mealAt, MEALS, suitsMeal } from "@/core/meals";
import { dietAllows, DIETS } from "@/core/policy";
import { openEmbeddedDb, setDb } from "@/db/client";
import { connect, rawDishes, rawRestaurants, restaurantOf } from "./helpers";

beforeAll(async () => setDb(await openEmbeddedDb()));

it("uses the time in India, not the server's", () => {
  const at = (utc: string) => mealAt(new Date(`2026-12-26T${utc}Z`));
  expect([at("23:29"), at("23:30")]).toEqual(["late_night", "breakfast"]); // 4:59 and 5:00 am in India
  expect([at("05:29"), at("05:30")]).toEqual(["breakfast", "lunch"]);
  expect([at("10:30"), at("13:30"), at("17:30")]).toEqual(["snack", "dinner", "late_night"]);
});

it("has something suitable for every meal, city and diet", () => {
  const gaps = [];
  for (const city of new Set(rawRestaurants.map((r) => r.city))) for (const diet of DIETS) for (const meal of MEALS) {
    const found = rawDishes.some((d) => restaurantOf(d).city === city && restaurantOf(d).is_open && suitsMeal(meal, d.name)
      && dietAllows(diet, { name: d.name, vegType: d.veg_type, jainFriendly: d.jain_friendly, allergens: d.allergens }));
    if (!found) gaps.push(`${city} ${diet} ${meal}`);
  }
  expect(gaps).toEqual([]);
});

it("puts suitable dishes first and hides nothing", async () => {
  const { call, token } = await connect({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
  const plain = (await call("search_restaurants", { limit: 20 })).data;
  const { data } = await call("search_restaurants", { meal: "breakfast", limit: 20 });
  expect(data.meal).toBe("breakfast");
  expect(data.total_restaurants).toBe(plain.total_restaurants);
  const suits = data.restaurants.map((r: any) => r.matching_dishes[0].suits_meal);
  expect(suits[0]).toBe(true);
  expect(suits).toEqual([...suits].sort((a, b) => Number(b) - Number(a)));
  expect(plain.meal).toBeNull();
  expect(plain.restaurants[0].matching_dishes[0]).not.toHaveProperty("suits_meal");
  expect((await call("search_restaurants", { meal: "now" })).data.meal).toBe(mealAt(new Date()));

  const response = await restaurants(new Request("http://twiggy.test/api/restaurants?meal=dinner", {
    headers: { Authorization: `Bearer ${token}` },
  }), { params: Promise.resolve({}) });
  expect((await response.json()).meal).toBe("dinner");
});
