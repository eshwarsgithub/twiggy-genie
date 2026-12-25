"use client";

import type { UIMessage } from "ai";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type Cart, type Order, type User } from "@/components/api";
import { Browse } from "@/components/browse";
import { Chat } from "@/components/chat";
import { storyOf, useGenie } from "@/components/genie";
import { Login } from "@/components/login";
import { Orders } from "@/components/orders";
import { Profile } from "@/components/profile";
import { Restaurants } from "@/components/restaurants";
import { Shell, useRoute } from "@/components/shell";

type Session = { user: User; chatId: string; messages: UIMessage[] };
const DONE = ["DELIVERED", "CANCELLED"];
const chatKey = (user: User) => `twiggy-chat-${user.id}`;

/** Reopens this user's last chat in this browser, or starts a new one. */
async function openSession(user: User): Promise<Session> {
  const saved = localStorage.getItem(chatKey(user));
  if (saved) {
    const chat = await api<{ messages: UIMessage[] }>(`/api/chat?id=${saved}`).catch(() => null);
    if (chat) return { user, chatId: saved, messages: chat.messages };
  }
  const chatId = crypto.randomUUID();
  localStorage.setItem(chatKey(user), chatId);
  return { user, chatId, messages: [] };
}

function App({ session, onUser, onNewChat, onLogOut }: {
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
        onOrder={() => { window.location.hash = "genie"; genie.say("Show me my order"); }} />}
      {route.view === "orders" && <Orders orders={orders} id={route.id} story={(id) => storyOf(id, genie.messages)} onCancel={cancel} />}
      {route.view === "profile" && <Profile user={user} onLogOut={onLogOut} onSaved={(saved) => { onUser(saved); refresh(); }} />}
    </Shell>
  );
}

export default function Home() {
  const [session, setSession] = useState<Session | null | "loading">("loading");
  const [problem, setProblem] = useState("");

  const enter = useCallback(async (user: User) => setSession(await openSession(user)), []);
  useEffect(() => {
    api<{ user: User }>("/api/me").then(({ user }) => enter(user)).catch((e) => {
      if (!(e instanceof ApiError && e.status === 401)) setProblem((e as Error).message);
      setSession(null);
    });
  }, [enter]);

  if (session === "loading") return <main className="loading"><strong className="logo">Twiggy Genie</strong></main>;
  if (!session) return <Login onLogin={enter} problem={problem} />;

  function newChat(user: User) {
    localStorage.removeItem(chatKey(user));
    void enter(user);
  }
  async function logOut() {
    await api("/api/auth/logout", "POST").catch(() => {});
    window.location.hash = "";
    setSession(null);
  }
  return <App key={session.chatId} session={session} onLogOut={logOut} onNewChat={() => newChat(session.user)}
    onUser={(user) => setSession({ ...session, user })} />;
}
