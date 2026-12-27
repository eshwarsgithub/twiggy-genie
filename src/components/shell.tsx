"use client";

import { useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { dietName, plain, type User } from "./api";
import { Icon } from "./dish";

const VIEWS = ["genie", "restaurants", "cart", "orders", "profile"] as const;
export type View = (typeof VIEWS)[number];
export type Route = { view: View; id?: string; filters: URLSearchParams };

function watchHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** Screens live in the hash (#orders/ord_1), so the chat keeps running while the user looks around. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(watchHash, () => window.location.hash, () => "");
  const [path = "", search] = hash.slice(1).split("?");
  const [view, id] = path.split("/");
  return { view: VIEWS.find((v) => v === view) ?? "genie", id: id || undefined, filters: new URLSearchParams(search) };
}

const TABS = [["genie", "Genie", "chat"], ["restaurants", "Restaurants", "food"], ["cart", "Cart", "cart"], ["orders", "Orders", "receipt"]] as const;

export function Shell({ user, route, inCart, children }: { user: User; route: Route; inCart: number; children: ReactNode }) {
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get("query") ?? "").trim();
    window.location.hash = query ? `restaurants?${new URLSearchParams({ query })}` : "restaurants";
  }
  const current = (view: View) => (route.view === view ? "page" as const : undefined);
  const rules = [user.name, dietName(user.diet).toLowerCase(), ...user.allergens.map((a) => `no ${plain(a)}`)];
  return (
    <div className="app">
      <header className={`top ${route.view}`}>
        <a href="#genie" className="logo">Twiggy Genie</a>
        <a href="#profile" className="where"><Icon name="pin" />{user.address}</a>
        <form role="search" onSubmit={search}>
          <Icon name="search" />
          <input key={route.filters.get("query")} name="query" type="search" maxLength={100} defaultValue={route.filters.get("query") ?? ""}
            aria-label="Search restaurants and dishes" placeholder="Search restaurants and dishes" />
        </form>
        <nav aria-label="Main">
          {TABS.map(([view, label, icon]) => (
            <a key={view} href={`#${view}`} aria-current={current(view)}><Icon name={icon} size={23} />{view === "cart" && inCart > 0 ? `Cart (${inCart})` : label}</a>
          ))}
          <a href="#profile" className="only-phone" aria-current={current("profile")}><Icon name="person" size={23} />Profile</a>
        </nav>
        <a href="#profile" className="me" aria-current={current("profile")}>{rules.join(", ")}</a>
      </header>
      {children}
    </div>
  );
}
