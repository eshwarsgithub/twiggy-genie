"use client";

import { useState, type FormEvent } from "react";
import { api, type User } from "./api";

const DEMOS = [
  ["veg_peanut", "Asha", "Veg, avoids peanut, Bengaluru"],
  ["jain", "Jinesh", "Jain, Mumbai"],
  ["nonveg_shellfish", "Ravi", "Non-veg, avoids shellfish, Chennai"],
] as const;
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

export function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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
    if (mode === "login") return enter("/api/auth/login", login);
    return enter("/api/auth/signup", {
      ...login, name: text("name"), diet: text("diet"), city: text("city"),
      allergens: text("allergens").split(",").map((a) => a.trim()).filter(Boolean),
      budget: Number(text("budget")) || null,
    });
  }

  return (
    <main className="login">
      <h1>Twiggy Genie</h1>
      <p>Tell Genie what you feel like eating. It checks your diet and allergies, and orders only after you say yes.</p>
      <h2>Try it now</h2>
      <div className="demos">
        {DEMOS.map(([id, name, about]) => (
          <button key={id} disabled={busy} onClick={() => enter("/api/auth/demo", { profile: id })}>
            <strong>Continue as {name}</strong><span>{about}</span>
          </button>
        ))}
      </div>
      <h2>{mode === "login" ? "Log in" : "Create an account"}</h2>
      <form onSubmit={submit}>
        {mode === "signup" && <label>Name<input name="name" required maxLength={80} /></label>}
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required minLength={mode === "signup" ? 8 : 1}
          autoComplete={mode === "signup" ? "new-password" : "current-password"} /></label>
        {mode === "signup" && <>
          <label>Diet<select name="diet">
            <option value="veg">Veg</option><option value="jain">Jain</option>
            <option value="eggetarian">Eggetarian</option><option value="nonveg">Non-veg</option>
          </select></label>
          <label>City<select name="city">{CITIES.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Allergies, separated by commas<input name="allergens" placeholder="peanut, dairy" /></label>
          <label>Usual budget per order (₹)<input name="budget" type="number" min={1} max={100000} /></label>
        </>}
        <button className="primary" disabled={busy}>{mode === "login" ? "Log in" : "Create account"}</button>
      </form>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="link" onClick={() => setMode(mode === "login" ? "signup" : "login")}>
        {mode === "login" ? "Create an account instead" : "I already have an account"}
      </button>
    </main>
  );
}
