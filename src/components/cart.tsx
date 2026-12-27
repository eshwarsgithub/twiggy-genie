"use client";

import { itemCount, plain, rupees, type Cart } from "./api";
import { DishArt, Stepper } from "./dish";

/** The cart as its own page, for people who order without chatting. */
export function CartPage({ cart, busy, onSet, onReview }: {
  cart: Cart | null; busy: boolean; onSet: (dishId: string, quantity: number) => void; onReview: () => void;
}) {
  if (!cart) return <main className="page"><p className="muted">Loading your cart…</p></main>;
  const count = itemCount(cart.items);
  if (count === 0) return (
    <main className="title">
      <h1>Your cart is empty</h1>
      <p>Add a dish from a restaurant, or tell Genie what you feel like.</p>
      <p><a className="button" href="#restaurants">See restaurants</a></p>
    </main>
  );
  return (
    <main>
      <section className="title">
        <h1>Your cart</h1>
        <p>{count} {count === 1 ? "item" : "items"} from {cart.restaurant_name}{cart.eta_minutes !== null && `, about ${cart.eta_minutes} min`}</p>
      </section>
      <div className="page">
        <section className="card basket" aria-label="Cart items">
          <ul className="items">
            {cart.items.map((i) => (
              <li key={i.dish_id}>
                <DishArt dish={i.name} />
                <span><strong>{i.name}</strong>{rupees(i.line_total)}<br />
                  Allergens: {i.allergens_listed.length > 0 ? i.allergens_listed.map(plain).join(", ") : "none listed"}</span>
                <Stepper name={i.name} quantity={i.quantity} onSet={(quantity) => onSet(i.dish_id, quantity)} />
              </li>
            ))}
          </ul>
          {cart.over_budget && <p className="warning">Over your {rupees(cart.budget!)} budget. You will be asked to confirm twice.</p>}
          {cart.warnings.map((w) => <p key={w} className="warning">{w}</p>)}
          <p className="total">Total <strong>{rupees(cart.total)}</strong></p>
          <button className="button" disabled={busy} onClick={onReview}>Review order</button>
          <a className="button outline" href={`#restaurants/${cart.restaurant_id}`}>Add more from {cart.restaurant_name}</a>
        </section>
      </div>
    </main>
  );
}
