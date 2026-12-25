import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import type { Db } from "./client";
import { dishes, restaurants } from "./schema";

type RawRestaurant = {
  id: string; name: string; city: string; cuisine: string; description: string; lat: number; lng: number;
  rating: number; open_hours: string; is_open: boolean; price_band: number;
};
type RawDish = {
  id: string; restaurant_id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number;
};

async function load<T>(file: string): Promise<T[]> {
  return JSON.parse(await readFile(path.join(process.cwd(), "data", file), "utf8"));
}

/** Loads the contest dataset once, keeping the original ids because the automated tests use them. */
export async function seedCatalogue(db: Db) {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(dishes);
  if (row!.n > 0) return;
  const rawRestaurants = await load<RawRestaurant>("restaurants.json");
  const rawDishes = await load<RawDish>("dishes.json");

  await db.transaction(async (tx) => {
    await tx.insert(restaurants).values(rawRestaurants.map((r) => ({
      id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, description: r.description, lat: r.lat, lng: r.lng,
      rating: r.rating, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band,
    })));
    for (let i = 0; i < rawDishes.length; i += 500) {
      await tx.insert(dishes).values(rawDishes.slice(i, i + 500).map((d) => ({
        id: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type, jainFriendly: d.jain_friendly,
        spiceLevel: d.spice_level, allergens: d.allergens, price: d.price, prepMinutes: d.prep_minutes, rating: d.rating,
      })));
    }
  });
}
