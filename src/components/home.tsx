"use client";

import type { UIMessage } from "ai";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { api, ApiError, type User } from "./api";
import type { Session } from "./app";
import { Login } from "./login";

/** The chat code is most of the JavaScript, so the welcome page does not wait for it. */
const loadApp = () => import("./app");
const App = lazy(loadApp);
const chatKey = (user: User) => `twiggy-chat-${user.id}`; // layout.tsx looks for this prefix.
const Splash = () => <div className="loading splash" aria-hidden="true"><strong className="logo">Twiggy Genie</strong></div>;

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

export default function Home() {
  const [session, setSession] = useState<Session | null | "loading">("loading");
  const [problem, setProblem] = useState("");

  const enter = useCallback(async (user: User) => setSession(await openSession(user)), []);
  useEffect(() => {
    void loadApp(); // Starts now, so that the app is ready by the time someone is logged in.
    api<{ user: User }>("/api/me").then(({ user }) => enter(user)).catch((e) => {
      if (!(e instanceof ApiError && e.status === 401)) setProblem((e as Error).message);
      setSession((now) => (now === "loading" ? null : now)); // They may have logged in meanwhile.
    });
  }, [enter]);

  // The welcome page is in the HTML, so visitors and search engines see it at once. People who have been here before
  // see the logo instead until we know who they are (see layout.tsx and .splash).
  if (!session || session === "loading") return (
    <div data-checking={session === "loading" || undefined}>
      {session === "loading" && <Splash />}
      <Login onLogin={enter} problem={problem} />
    </div>
  );

  function newChat(user: User) {
    localStorage.removeItem(chatKey(user));
    void enter(user);
  }
  async function logOut() {
    await api("/api/auth/logout", "POST").catch(() => {});
    window.location.hash = "";
    setSession(null);
  }
  return (
    <Suspense fallback={<div className="loading"><strong className="logo">Twiggy Genie</strong></div>}>
      <App key={session.chatId} session={session} onLogOut={logOut} onNewChat={() => newChat(session.user)}
        onUser={(user) => setSession({ ...session, user })} />
    </Suspense>
  );
}
