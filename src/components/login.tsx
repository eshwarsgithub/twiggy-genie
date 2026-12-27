"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import { api, type User } from "./api";
import { DishArt, Icon } from "./dish";
import { CITIES, FoodRules, readRules } from "./food-rules";

const DEMOS = [
  ["veg_peanut", "Asha", "Veg, avoids peanut, Bengaluru", "Masala Dosa"],
  ["jain", "Jinesh", "Jain, Mumbai", "Idli Sambar"],
  ["nonveg_shellfish", "Ravi", "Non-veg, avoids shellfish, Chennai", "Chicken"],
] as const;

export function Login({ onLogin, problem }: { onLogin: (user: User) => void; problem?: string }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // False in the HTML from the server. Without our code, the browser would send the form itself.
  const ready = useSyncExternalStore(() => () => {}, () => true, () => false);
  const signingUp = mode === "signup";

  async function enter(path: string, body: object) {
    setBusy(true);
    setError("");
    try {
      onLogin((await api<{ user: User }>(path, "POST", body)).user);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    const login = { email: text("email"), password: text("password") };
    void (signingUp
      ? enter("/api/auth/signup", { ...login, name: text("name"), ...readRules(form) })
      : enter("/api/auth/login", login));
  }

  return (
    <main className="welcome">
      <section className="hero">
        <strong className="logo">Twiggy Genie</strong>
        <h1>Tell Genie what you feel like eating.</h1>
        <p>It checks your diet and allergies, and orders only after you say yes.</p>
        <a href="/trust">See what happens when someone tries to fool it</a>
        <div className="plates"><DishArt dish="Paneer" /><DishArt dish="Dosa" /></div>
      </section>
      <section className="enter">
        <div>
          <h2>Try it now</h2>
          <p className="muted">No sign-up needed. Pick someone to order as.</p>
        </div>
        <div className="demos">
          {DEMOS.map(([id, name, about, dish]) => (
            <button key={id} disabled={busy} onClick={() => enter("/api/auth/demo", { profile: id })}>
              <DishArt dish={dish} />
              <span><strong>Continue as {name}</strong>{about}</span>
              <Icon name="arrow" size={24} />
            </button>
          ))}
        </div>
        <h3>{signingUp ? "Create an account" : "Or log in"}</h3>
        <form key={mode} method="post" onSubmit={submit}>
          {signingUp && <label className="field">Name<input name="name" required maxLength={80} autoComplete="name" /></label>}
          <label className="field">Email<input name="email" type="email" required autoComplete="email" /></label>
          <label className="field">Password{signingUp && ", at least 8 characters"}
            <input name="password" type="password" required minLength={signingUp ? 8 : 1}
              autoComplete={signingUp ? "new-password" : "current-password"} /></label>
          {signingUp && <>
            <FoodRules />
            <label className="field">City<select name="city">{CITIES.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="field">Usual budget per order (₹), if you have one
              <input name="budget" type="number" min={1} max={100000} /></label>
          </>}
          {(error || problem) && <p role="alert" className="error">{error || problem}</p>}
          <button className="button dark" disabled={busy || !ready}>{signingUp ? "Create account" : "Log in"}</button>
        </form>
        <button className="link" onClick={() => { setError(""); setMode(signingUp ? "login" : "signup"); }}>
          {signingUp ? "I already have an account" : "Create an account"}
        </button>
      </section>
    </main>
  );
}
