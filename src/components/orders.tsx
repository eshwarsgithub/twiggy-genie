"use client";

import { TIMELINE } from "@/core/lifecycle";
import { itemList, plain, rupees, type Order } from "./api";
import { Delivery } from "./delivery";
import { DishArt } from "./dish";
import type { Step } from "./genie";

export const STAGES: Record<string, string> = {
  PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Preparing", OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered", CANCELLED: "Cancelled",
};
const time = (at: number) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

function words(order: Order) {
  const { restaurant_name: place, delivery_address: address } = order.order;
  const dosa = order.order.items.length === 1 && /dosa/i.test(order.order.items[0]!.name);
  switch (order.status) {
    case "PLACED": return ["Your order is in.", `Waiting for ${place} to accept it.`];
    case "ACCEPTED": return ["The kitchen said yes.", "Cooking starts soon. You can still cancel."];
    case "PREPARING": return [dosa ? "Your dosa is on the tawa." : "The kitchen is on it.", ""];
    case "OUT_FOR_DELIVERY": return [dosa ? "Your dosa is on the road." : "Your food is on the road.", ""];
    case "DELIVERED": return ["Time to eat.", `Delivered to ${address}.`];
    default: return ["Order cancelled.", "The kitchen hadn't started, so nothing was cooked."];
  }
}

function whyLocked(status: string) {
  if (status === "PREPARING") return "The kitchen has started, so this order can't be cancelled.";
  if (status === "OUT_FOR_DELIVERY") return "It's on the way, so this order can't be cancelled.";
  return status === "DELIVERED" ? "This order is complete." : "This order was cancelled.";
}

export function Orders({ orders, id, story, onCancel }: {
  orders: Order[] | null; id?: string; story: (orderId: string) => Step[]; onCancel: (id: string) => void;
}) {
  if (!orders) return <main className="page"><p className="muted">Loading your orders…</p></main>;
  const current = orders.find((o) => o.order_id === id) ?? orders[0];
  if (!current) return (
    <main className="title">
      <h1>No orders yet</h1>
      <p>Tell Genie what you feel like, and your order will show up here.</p>
      <p><a className="button" href="#genie">Ask Genie</a></p>
    </main>
  );

  const { order, status, history } = current;
  const [headline, note] = words(current) as [string, string];
  const placedAt = Date.parse(current.placed_at);
  const left = Math.ceil((placedAt + TIMELINE.at(-1)!.atSeconds * 1000 - Date.now()) / 60_000);
  const steps = story(current.order_id);
  const listed = [...new Set(order.items.flatMap((i) => i.allergens_listed))].map(plain).join(", ");
  const others = orders.filter((o) => o !== current).slice(0, 10);
  return (
    <main className="orders">
      <section className="title">
        <div className="track">
          <div>
            <p>{itemList(order.items)} from {order.restaurant_name}</p>
            <h1>{headline}</h1>
            <p role="status">{note || `About ${Math.max(left, 1)} ${left > 1 ? "minutes" : "minute"} to go, in demo time.`}</p>
          </div>
          <DishArt dish={order.items[0]!.name} />
        </div>
        <ol className="stages">
          {TIMELINE.map((stage) => {
            const reached = history.find((h) => h.status === stage.status);
            return (
              <li key={stage.status} className={reached ? "reached" : ""} aria-current={stage.status === status ? "step" : undefined}>
                <strong>{STAGES[stage.status]}</strong>
                {reached ? `At ${time(Date.parse(reached.at))}` : status === "CANCELLED" ? "Cancelled" : `Due at ${time(placedAt + stage.atSeconds * 1000)}`}
              </li>
            );
          })}
        </ol>
      </section>
      <div className="page split">
        <div>
          <Delivery key={current.order_id} order={current} />
          {steps.length > 0 && <section>
            <h2>How this order happened</h2>
            <p className="muted">Each step in your chat, and who made the call. “Code” is a fixed rule, not the AI.</p>
            <ol className="story">
              {steps.map((s, i) => <li key={i}><b className={s.who}>{s.who}</b><strong>{s.what}</strong><span>{s.detail}</span></li>)}
            </ol>
          </section>}
          <section>
            <h2>Replay this order</h2>
            <p className="muted">See every request an assistant made, what the rules said, and what would change with another diet or allergy.</p>
            <a className="button outline replay" href={`/replay/${current.order_id}`}>Open the replay</a>
          </section>
          {others.length > 0 && <section>
            <h2>{steps.length > 0 ? "Other orders" : "Your other orders"}</h2>
            <ul className="past">
              {others.map((o) => (
                <li key={o.order_id}><a href={`#orders/${o.order_id}`}>
                  <DishArt dish={o.order.items[0]!.name} />
                  <span><strong>{itemList(o.order.items)}</strong>{o.order.restaurant_name}, {rupees(o.order.total)}</span>
                  <b>{STAGES[o.status]}</b>
                </a></li>
              ))}
            </ul>
          </section>}
        </div>
        <section className="receipt">
          <h2>Safety receipt</h2>
          <dl>
            {order.items.map((i) => <div key={i.dish_id}><dt>{i.quantity} × {i.name}</dt><dd>{rupees(i.line_total)}</dd></div>)}
            <div><dt>Allergens</dt><dd>{listed || "None listed"}</dd></div>
            <div><dt>Deliver to</dt><dd>{order.delivery_address}</dd></div>
            <div><dt>Your yes</dt><dd>After the preview</dd></div>
            <div className="sum"><dt>Total</dt><dd>{rupees(order.total)}</dd></div>
          </dl>
          {current.can_cancel
            ? <button className="button outline light" onClick={() => onCancel(current.order_id)}>Cancel order</button>
            : <p>{whyLocked(status)}</p>}
          <a className="button" href="#genie">Back to Genie</a>
          <p className="small">Deliveries are simulated: every order arrives five minutes after it&apos;s placed.</p>
        </section>
      </div>
    </main>
  );
}
