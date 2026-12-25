"use client";

import { api, rupees, type Cart, type Order } from "./api";

export function SidePanel({ cart, orders, onChange }: { cart: Cart | null; orders: Order[]; onChange: () => void }) {
  async function cancel(id: string) {
    await api(`/api/orders/${id}/cancel`, "POST").catch((e: Error) => alert(e.message));
    onChange();
  }
  return (
    <aside>
      <h2>Your cart</h2>
      {!cart?.items.length ? <p>Nothing here yet.</p> : <>
        <p>{cart.restaurant_name}</p>
        <ul>{cart.items.map((i) => <li key={i.dish_id}><span>{i.quantity} × {i.name}</span><span>{rupees(i.line_total)}</span></li>)}</ul>
        <p className="total"><span>Total</span><span>{rupees(cart.total)}</span></p>
        {cart.eta_minutes !== null && <p>About {cart.eta_minutes} minutes</p>}
        {cart.warnings.map((w) => <p key={w} className="warning">{w}</p>)}
      </>}
      {orders.length > 0 && <h2>Your orders</h2>}
      {orders.slice(0, 5).map((o) => (
        <div key={o.order_id} className="order">
          <strong>{o.status.replaceAll("_", " ").toLowerCase()}</strong>
          <span>{o.order.restaurant_name}, {rupees(o.order.total)}</span>
          {o.can_cancel && <button onClick={() => cancel(o.order_id)}>Cancel</button>}
        </div>
      ))}
    </aside>
  );
}
