"use client";

import type { UIMessage } from "ai";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type Cart, type Order, type User } from "@/components/api";
import { Chat } from "@/components/chat";
import { Login } from "@/components/login";
import { SidePanel } from "@/components/side-panel";

type Session = { user: User; chatId: string; messages: UIMessage[] };
const DONE = ["DELIVERED", "CANCELLED"];

/** Reopens this user's last chat in this browser, or starts a new one. */
async function openSession(user: User): Promise<Session> {
  const key = `twiggy-chat-${user.id}`;
  const saved = localStorage.getItem(key);
  if (saved) {
    const chat = await api<{ messages: UIMessage[] }>(`/api/chat?id=${saved}`).catch(() => null);
    if (chat) return { user, chatId: saved, messages: chat.messages };
  }
  const chatId = crypto.randomUUID();
  localStorage.setItem(key, chatId);
  return { user, chatId, messages: [] };
}

export default function Home() {
  const [session, setSession] = useState<Session | null | "loading">("loading");
  const [cart, setCart] = useState<Cart | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [problem, setProblem] = useState("");

  const enter = useCallback(async (user: User) => setSession(await openSession(user)), []);
  useEffect(() => {
    api<{ user: User }>("/api/me").then(({ user }) => enter(user)).catch((e) => {
      if (!(e instanceof ApiError && e.status === 401)) setProblem((e as Error).message);
      setSession(null);
    });
  }, [enter]);

  const refresh = useCallback(() => {
    api<Cart>("/api/cart").then(setCart).catch(() => {});
    api<{ orders: Order[] }>("/api/orders").then((r) => setOrders(r.orders)).catch(() => {});
  }, []);
  const active = orders.some((o) => !DONE.includes(o.status));
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [active, refresh]);

  if (session === "loading") return <main className="login"><p>Loading…</p></main>;
  if (!session) return <>{problem && <p role="alert" className="error">{problem}</p>}<Login onLogin={enter} /></>;

  const { user, chatId, messages } = session;
  function newChat() {
    localStorage.removeItem(`twiggy-chat-${user.id}`);
    void enter(user);
  }
  async function logOut() {
    await api("/api/auth/logout", "POST").catch(() => {});
    setCart(null);
    setOrders([]);
    setSession(null);
  }
  return (
    <div className="app">
      <header>
        <h1>Twiggy Genie</h1>
        <span>{user.name}: {user.diet}{user.allergens.length > 0 && `, avoids ${user.allergens.join(", ")}`}, {user.city}</span>
        <button onClick={newChat}>New chat</button>
        <button onClick={logOut}>Log out</button>
      </header>
      <Chat key={chatId} id={chatId} initial={messages} onToolDone={refresh} />
      <SidePanel cart={cart} orders={orders} onChange={refresh} />
    </div>
  );
}
