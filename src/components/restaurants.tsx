"use client";

import { useEffect, useState } from "react";
import { api, itemCount, rupees, type Cart, type Found, type Menu, type SearchResult, type User } from "./api";
import { AddButton } from "./browse";
import { CUISINES, DishArt } from "./dish";
import type { Route } from "./shell";

type Add = (dishId: string, replace: boolean) => void;

function VegMark({ type }: { type: "veg" | "egg" | "nonveg" }) {
  return <span className={`mark ${type}`} role="img" aria-label={type === "veg" ? "Veg" : type === "egg" ? "Contains egg" : "Non-veg"} />;
}

function MenuPanel({ id, query, user, cart, busy, onAdd, onOrder }: {
  id: string; query: string; user: User; cart: Cart | null; busy: boolean; onAdd: Add; onOrder: () => void;
}) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let current = true;
    setProblem("");
    api<Menu>(`/api/restaurants/${encodeURIComponent(id)}/menu`)
      .then((m) => { if (current) setMenu(m); }).catch((e: Error) => { if (current) setProblem(e.message); });
    return () => { current = false; };
  }, [id, user]);

  if (problem) return <section className="menu"><p role="alert" className="warning">{problem}</p></section>;
  if (!menu) return <section className="menu"><p className="muted">Loading the menu…</p></section>;
  const { restaurant, dishes, warnings } = menu;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = (name: string) => Number(words.length > 0 && words.some((w) => name.toLowerCase().includes(w)));
  const allowed = dishes.filter((d) => d.can_order).sort((a, b) => hits(b.name) - hits(a.name));
  const blocked = dishes.filter((d) => !d.can_order);
  return (
    <section className="menu" aria-label={`Menu of ${restaurant.name}`}>
      <a href="#restaurants" className="only-phone back">All restaurants</a>
      <h2>{restaurant.name}</h2>
      <p className="muted">{restaurant.cuisine}, rated {restaurant.rating.toFixed(1)}, {restaurant.is_open ? `open ${restaurant.open_hours.replace("-", "–")}` : "closed, not taking orders"}</p>
      {warnings.map((w) => <p key={w} className="warning">{w}</p>)}
      <ul>
        {allowed.map((d) => (
          <li key={d.id}>
            <DishArt dish={d.name} />
            <span><strong><VegMark type={d.veg_type} /> {d.name}</strong>
              Rated {d.rating.toFixed(1)}, {d.spice_level === 0 ? "not spicy" : `spice ${d.spice_level} of 5`}, {d.eta_minutes} min<br />
              <b>{rupees(d.price)}</b></span>
            {restaurant.is_open && <AddButton dish={d} restaurant={restaurant.name} cart={cart} onAdd={onAdd} />}
          </li>
        ))}
      </ul>
      {allowed.length === 0 && <p>Nothing here fits your food rules.</p>}
      {blocked.length > 0 && <details className="blocked">
        <summary>Not for you, {user.name}: {blocked.length} {blocked.length === 1 ? "dish" : "dishes"}</summary>
        <ul>{blocked.map((d) => (
          <li key={d.id}><DishArt dish={d.name} /><span>{d.name}</span><em>{d.blocked_reasons.join(", ")}</em></li>
        ))}</ul>
      </details>}
      {cart && cart.items.length > 0 && <footer>
        <span>{itemCount(cart.items)} {itemCount(cart.items) === 1 ? "item" : "items"}, {rupees(cart.total)}
          {cart.restaurant_name !== restaurant.name && ` from ${cart.restaurant_name}`}
          {cart.over_budget && `, over your ${rupees(cart.budget!)} budget`}</span>
        <button className="button yellow" disabled={busy} onClick={onOrder}>Ask Genie to order</button>
      </footer>}
    </section>
  );
}

export function Restaurants({ user, route, cart, busy, onAdd, onOrder }: {
  user: User; route: Route; cart: Cart | null; busy: boolean; onAdd: Add; onOrder: () => void;
}) {
  const [places, setPlaces] = useState<Found[] | null>(null);
  const [problem, setProblem] = useState("");
  const query = route.filters.get("query") ?? "";
  const cuisine = route.filters.get("cuisine");
  useEffect(() => {
    let current = true;
    setProblem("");
    api<SearchResult>(`/api/restaurants?${new URLSearchParams({ include_closed: "true", limit: "20", ...(query && { query }) })}`)
      .then((r) => { if (current) setPlaces(r.restaurants); }).catch((e: Error) => { if (current) setProblem(e.message); });
    return () => { current = false; };
  }, [query, user]);

  const link = (next: Record<string, string>, id?: string) => {
    const filters = new URLSearchParams({ ...(query && { query }), ...next });
    return `#restaurants${id ? `/${id}` : ""}${filters.size ? `?${filters}` : ""}`;
  };
  const present = Object.keys(CUISINES).filter((c) => places?.some((p) => p.cuisine === c));
  const shown = present.filter((c) => !cuisine || c === cuisine);
  const visible = places?.filter((p) => !cuisine || p.cuisine === cuisine) ?? [];
  const selected = route.id ?? (visible.find((p) => p.is_open) ?? visible[0])?.id;
  const open = visible.filter((p) => p.is_open).length;

  return (
    <main className={`restaurants ${route.id ? "picked" : ""}`}>
      <section className="title">
        <div>
          <h1>{query ? `“${query}” in ${user.city}` : `Restaurants in ${user.city}`}</h1>
          {visible.length > 0 && <p>{open} of {visible.length} places with food that fits your rules are open</p>}
        </div>
        <nav aria-label="Cuisine" className="chips links">
          <a href={link({})} aria-current={!cuisine || undefined}>All</a>
          {present.map((c) => <a key={c} href={link({ cuisine: c })} aria-current={c === cuisine || undefined}>{c}</a>)}
          {query && <a href="#restaurants">Clear search</a>}
        </nav>
      </section>
      <div className="page split">
        <div className="groups">
          {problem && <p role="alert" className="warning">{problem}</p>}
          {!places && !problem && <p className="muted">Loading restaurants…</p>}
          {places && visible.length === 0 && <p>Nothing here fits both this search and your food rules. Try another word, or ask Genie.</p>}
          {shown.map((c) => (
            <section key={c} className="group">
              <h2 style={{ background: CUISINES[c]!.colour }}>{c}<DishArt cuisine={c} /></h2>
              <ul>{visible.filter((p) => p.cuisine === c).map((p) => (
                <li key={p.id}><a href={link(cuisine ? { cuisine } : {}, p.id)} aria-current={p.id === selected || undefined} className={p.is_open ? "" : "closed"}>
                  <span><strong>{p.name}</strong>{!p.is_open ? "Closed, not taking orders"
                    : query ? p.matching_dishes.slice(0, 2).map((d) => `${d.name} ${rupees(d.price)}`).join(", ")
                      : `${"₹".repeat(p.price_band)}, from ${p.fastest_eta_minutes} min`}</span>
                  <b>{p.rating.toFixed(1)}</b>
                </a></li>
              ))}</ul>
            </section>
          ))}
        </div>
        {selected && <MenuPanel id={selected} query={query} user={user} cart={cart} busy={busy} onAdd={onAdd} onOrder={onOrder} />}
      </div>
    </main>
  );
}
