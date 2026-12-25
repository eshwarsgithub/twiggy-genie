"use client";

import type { UIMessage } from "ai";
import { useEffect, useState } from "react";
import { api, dietName, itemCount, plain, rupees, type Cart, type Dish, type Found, type SearchResult, type User } from "./api";
import { CUISINES, DishArt } from "./dish";
import { latestSearch } from "./genie";

const COLOURS = ["var(--red)", "var(--green)", "var(--purple)", "var(--blue)"];

/** One dish from each restaurant in turn, so that four cards do not all come from the first place. */
function pickDishes(places: Found[], count: number) {
  const picks: { dish: Dish; place: Found }[] = [];
  for (let round = 0; round < 5 && picks.length < count; round += 1) {
    for (const place of places) {
      const dish = place.matching_dishes[round];
      if (dish && picks.length < count) picks.push({ dish, place });
    }
  }
  return picks;
}

function describeSearch(filters: Record<string, unknown>, user: User) {
  const excluded = Array.isArray(filters.exclude_allergens) ? filters.exclude_allergens.map(String) : [];
  const avoided = [...new Set([...user.allergens, ...excluded])];
  return [
    filters.query && `“${filters.query}”`, filters.cuisine, Number(filters.min_spice) >= 3 && "spicy",
    dietName(user.diet).toLowerCase(), ...avoided.map((a) => `no ${plain(a)} listed`),
    filters.max_price && `up to ${rupees(Number(filters.max_price))}`,
    filters.people && `for ${filters.people}`,
    filters.max_order_total && `order total up to ${rupees(Number(filters.max_order_total))}`,
    filters.ordered_before && "ordered before",
    filters.max_eta_minutes && `within ${filters.max_eta_minutes} minutes`,
  ].filter(Boolean).join(", ");
}

/** Says what the press will do: a cart holds one restaurant's food. */
export function AddButton({ dish, restaurant, cart, onAdd }: {
  dish: Dish; restaurant: string; cart: Cart | null; onAdd: (dishId: string, replace: boolean) => void;
}) {
  const quantity = cart?.items.find((i) => i.dish_id === dish.id)?.quantity;
  if (quantity) return <span className="in-cart">{quantity === 1 ? "In cart" : `${quantity} in cart`}</span>;
  const swaps = Boolean(cart?.items.length) && cart!.restaurant_name !== restaurant;
  function add() {
    const many = swaps && itemCount(cart!.items) > 1;
    if (many && !window.confirm(`Empty your cart from ${cart!.restaurant_name} and start with ${dish.name}?`)) return;
    onAdd(dish.id, swaps);
  }
  return <button className="add" onClick={add} aria-label={swaps ? `Swap your cart to ${dish.name}` : `Add ${dish.name}`}>{swaps ? "Swap" : "Add"}</button>;
}

export function Browse({ user, messages, cart, onAdd }: {
  user: User; messages: UIMessage[]; cart: Cart | null; onAdd: (dishId: string, replace: boolean) => void;
}) {
  const [places, setPlaces] = useState<Found[]>([]);
  useEffect(() => {
    api<SearchResult>("/api/restaurants?limit=20").then((r) => setPlaces(r.restaurants)).catch(() => {});
  }, [user]);

  const nearby = Object.keys(CUISINES).filter((c) => places.length === 0 || places.some((p) => p.cuisine === c));
  const search = latestSearch(messages);
  const picks = pickDishes(search?.result.restaurants ?? places, 4);
  const found = search?.result.restaurants.reduce((sum, r) => sum + r.matching_dish_count, 0) ?? 0;
  const more = search !== null && search.result.total_restaurants > search.result.restaurants.length;
  const quickest = [...places].sort((a, b) => a.fastest_eta_minutes - b.fastest_eta_minutes).slice(0, 3);

  return (
    <main className="browse">
      <section className="craving">
        <h1>What are you craving?</h1>
        <div className="cuisines">
          {nearby.map((cuisine) => (
            <a key={cuisine} href={`#restaurants?${new URLSearchParams({ cuisine })}`}><DishArt cuisine={cuisine} />{cuisine}</a>
          ))}
        </div>
      </section>
      <div className="page">
        <section>
          <h2>{!search ? "Top rated for you" : more ? `Genie found food at ${search.result.total_restaurants} places` : `Genie found ${found} for you`}</h2>
          <p className="muted sentence">{describeSearch(search?.filters ?? {}, user)}</p>
          <ul className="dishes">
            {picks.map(({ dish, place }, i) => (
              <li key={dish.id} style={{ background: COLOURS[i] }}>
                <DishArt dish={dish.name} />
                <div><strong>{dish.name}</strong>Rated {dish.rating.toFixed(1)}, {dish.eta_minutes} min<br />{place.name}</div>
                <p><strong>{rupees(dish.price)}</strong><AddButton dish={dish} restaurant={place.name} cart={cart} onAdd={onAdd} /></p>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2>Quickest to reach you</h2>
          <ul className="nearby">
            {quickest.map((r) => (
              <li key={r.id}><a href={`#restaurants/${r.id}`}>
                <span style={{ background: CUISINES[r.cuisine]?.colour }}><DishArt cuisine={r.cuisine} /></span>
                <span><strong>{r.name}</strong>{r.cuisine}<br />Rated {r.rating.toFixed(1)}, from {r.fastest_eta_minutes} min</span>
              </a></li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
