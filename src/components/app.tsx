"use client";

import type { UIMessage } from "ai";
import { useCallback, useEffect, useState } from "react";
import { SHOW_ORDER } from "@/agent/gate";
import { api, type Cart, type Order, type User } from "./api";
import { Browse } from "./browse";
import { Chat } from "./chat";
import { storyOf, useGenie } from "./genie";
import { Orders } from "./orders";
import { Profile } from "./profile";
import { Restaurants } from "./restaurants";
import { Shell, useRoute } from "./shell";

export type Session = { user: User; chatId: string; messages: UIMessage[] };
const DONE = ["DELIVERED", "CANCELLED"];

export default function App({ session, onUser, onNewChat, onLogOut }: {
  session: Session; onUser: (user: User) => void; onNewChat: () => void; onLogOut: () => void;
}) {
  const { user, chatId, messages: initial } = session;
  const route = useRoute();
  const [cart, setCart] = useState<Cart | null>(null);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [problem, setProblem] = useState("");

  const refresh = useCallback(() => {
    api<Cart>("/api/cart").then(setCart).catch(() => {});
    api<{ orders: Order[] }>("/api/orders").then((r) => setOrders(r.orders)).catch(() => {});
  }, []);
  const genie = useGenie(chatId, initial, refresh);

  const underway = orders?.filter((o) => !DONE.includes(o.status)) ?? [];
  const active = underway.length > 0;
  const live = (underway.find((o) => o.order_id === route.id) ?? underway[0])?.order_id;
  // The server pushes each change of this order. The browser reconnects by itself.
  useEffect(() => {
    if (!live) return;
    const source = new EventSource(`/api/orders/${live}/events`);
    source.addEventListener("order", (event) => {
      const latest: Order = JSON.parse(event.data);
      setOrders((all) => all?.map((o) => (o.order_id === latest.order_id ? latest : o)) ?? null);
    });
    return () => source.close();
  }, [live]);
  // A slow refresh keeps any other orders and the minutes left up to date.
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(refresh, 20_000);
    return () => clearInterval(timer);
  }, [active, refresh]);
  useEffect(() => { window.scrollTo(0, 0); }, [route.view, route.id]);

  const attempt = (work: Promise<unknown>) => {
    setProblem("");
    work.catch((e: Error) => setProblem(e.message)).finally(refresh);
  };
  const change = (body: object) => attempt(api<Cart>("/api/cart", "POST", body).then(setCart));
  const add = (dish_id: string, replace_cart: boolean) => change({ dish_id, quantity: 1, replace_cart });
  const cancel = (id: string) => attempt(api(`/api/orders/${id}/cancel`, "POST"));

  return (
    <Shell user={user} route={route}>
      {problem && <p role="alert" className="toast">{problem}<button onClick={() => setProblem("")}>Close</button></p>}
      {route.view === "genie" && <div className="home">
        <Browse user={user} messages={genie.messages} cart={cart} onAdd={add} />
        <Chat genie={genie} cart={cart} budget={user.budget} orders={orders ?? []} onCancel={cancel} onNew={onNewChat}
          onSet={(dish_id, quantity) => change({ dish_id, quantity, mode: "set" })} />
      </div>}
      {route.view === "restaurants" && <Restaurants user={user} route={route} cart={cart} busy={genie.busy} onAdd={add}
        onOrder={() => { window.location.hash = "genie"; genie.say(SHOW_ORDER); }} />}
      {route.view === "orders" && <Orders orders={orders} id={route.id} story={(id) => storyOf(id, genie.messages)} onCancel={cancel} />}
      {route.view === "profile" && <Profile user={user} onLogOut={onLogOut} onSaved={(saved) => { onUser(saved); refresh(); }} />}
    </Shell>
  );
}
