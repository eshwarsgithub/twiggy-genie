"use client";

import { useState, type FormEvent } from "react";
import { api, type User } from "./api";
import { CITIES, FoodRules, readRules } from "./food-rules";

function Connect() {
  const [token, setToken] = useState("");
  const [note, setNote] = useState("");
  async function create() {
    try {
      setToken((await api<{ token: string }>("/api/tokens", "POST")).token);
      setNote("");
    } catch (e) { setNote((e as Error).message); }
  }
  async function disconnect() {
    try {
      const { revoked } = await api<{ revoked: number }>("/api/tokens", "DELETE");
      setToken("");
      setNote(revoked === 0 ? "No assistant was connected." : "Done. Every assistant is disconnected, and its token no longer works.");
    } catch (e) { setNote((e as Error).message); }
  }
  return (
    <section className="connect">
      <h2>Order from Claude or Cursor</h2>
      <p>Connect any assistant that supports MCP. It gets the same tools as Genie and has to follow the same rules.</p>
      <h3>1. Add this server address</h3>
      <code>{window.location.origin}/mcp</code>
      <h3>2. Send this token as a Bearer token</h3>
      {token ? <>
        <code>{token}</code>
        <button className="button yellow" onClick={() => navigator.clipboard.writeText(token).then(() => setNote("Copied."), () => setNote("Couldn't copy. Select the token and copy it."))}>Copy token</button>
      </> : <button className="button yellow" onClick={create}>Create a token</button>}
      <button className="link" onClick={disconnect}>Disconnect all assistants</button>
      {note && <p role="status">{note}</p>}
      <a href="/trust">See how the rules hold up when an assistant is fooled</a>
      <p className="small">Shown once and valid for 60 days. Keep it private: it can place orders as you.</p>
    </section>
  );
}

export function Profile({ user, onSaved, onLogOut }: { user: User; onSaved: (user: User) => void; onLogOut: () => void }) {
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const address = String(form.get("address")).trim();
    setBusy(true);
    try {
      // An untouched address is left out, so that moving city also moves the address.
      const { user: saved } = await api<{ user: User }>("/api/me", "PATCH", { ...readRules(form), ...(address !== user.address && { address }) });
      onSaved(saved);
      setNote({ text: "Saved. Genie will follow these." });
    } catch (e) { setNote({ text: (e as Error).message, bad: true }); }
    setBusy(false);
  }

  return (
    <main>
      <section className="title">
        <h1>Your food rules</h1>
        <p>Genie follows these on every order. You can add a limit in chat, but only this page can remove one.</p>
      </section>
      <div className="page split">
        <form key={JSON.stringify(user)} className="rules" onSubmit={save} onChange={() => setNote(null)}>
          <FoodRules user={user} />
          <fieldset>
            <legend>Where, and how much?</legend>
            <div className="fields">
              <label className="field">Address<input name="address" defaultValue={user.address} maxLength={200} required /></label>
              <label className="field">City<select name="city" defaultValue={user.city}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></label>
              <label className="field">Usual budget (₹)<input name="budget" type="number" min={1} max={100000} defaultValue={user.budget ?? ""} /></label>
            </div>
            <p className="muted">Genie asks for a second yes when an order goes over your budget or above ₹2,000.</p>
          </fieldset>
          <div className="save">
            <button className="button" disabled={busy}>Save my rules</button>
            <button type="button" className="link" onClick={onLogOut}>Log out</button>
            {note && <p role={note.bad ? "alert" : "status"} className={note.bad ? "warning" : ""}>{note.text}</p>}
          </div>
        </form>
        <Connect />
      </div>
    </main>
  );
}
