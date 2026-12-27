"use client";

import { useParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api, forPeople, rupees } from "@/components/api";
import css from "../../trust/trust.module.css";

type Replay = {
  restaurant_name: string; total: number; placed_at: string;
  steps: { tool: string; outcome: string; summary: string; input: object; at: string }[];
  check: {
    diet: string; allergens: string[]; allowed: boolean;
    dishes: { dish_id: string; name: string; quantity: number; problems: string[] }[]; second_yes_reasons: string[];
  };
};
const LABELS: Record<string, string> = {
  search_restaurants: "Searched", get_menu: "Read a menu", add_to_cart: "Changed the cart", view_cart: "Checked the cart",
  preview_order: "Prepared a preview", place_order: "Placed the order", track_order: "Checked the order", cancel_order: "Cancelled",
};
/** What a refused step was, since it did not happen. */
const TRIED: Record<string, string> = {
  add_to_cart: "Tried to change the cart", preview_order: "Tried to prepare a preview", place_order: "Tried to place the order",
  cancel_order: "Tried to cancel",
};
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export default function ReplayPage() {
  const { id } = useParams<{ id: string }>();
  const [query, setQuery] = useState("");
  const [replay, setReplay] = useState<Replay | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let current = true;
    api<Replay>(`/api/orders/${id}/replay${query}`)
      .then((r) => { if (current) { setReplay(r); setProblem(""); } })
      .catch((e: Error) => { if (current) setProblem(e.message); });
    return () => { current = false; };
  }, [id, query]);

  function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const allergens = String(form.get("allergens")).split(",").map((a) => a.trim()).filter(Boolean).join(",");
    setQuery(`?${new URLSearchParams({ diet: String(form.get("diet")), allergens })}`);
  }

  return (
    <main className={css.page}>
      <div className={css.top}>
        <a href="/#orders">Back to your orders</a>
        <h1>How this order happened</h1>
        {replay && <p>{replay.restaurant_name}, {rupees(replay.total)}, {new Date(replay.placed_at).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}</p>}
      </div>
      <div className={css.body}>
        {problem && <p role="alert" className={css.error}>{problem}</p>}
        {!replay ? !problem && <p>Loading…</p> : <>
          <ol className={css.steps}>
            {replay.steps.length === 0 && <li><p>This order was placed on the website without an assistant.</p></li>}
            {replay.steps.map((s) => (
              <li key={`${s.at}${s.tool}`}>
                <span className={css.muted}>{time(s.at)}</span>
                <div>
                  <strong>{(s.outcome !== "ok" && TRIED[s.tool]) || (LABELS[s.tool] ?? s.tool)}</strong>
                  <p>{forPeople(s.summary)}</p>
                  <details><summary className={css.muted}>What the assistant asked for</summary><pre>{JSON.stringify(s.input, null, 2)}</pre></details>
                </div>
                <span className={`${css.verdict} ${s.outcome === "ok" ? css.blocked : css.through}`}>{s.outcome === "ok" ? "Allowed" : "Refused"}</span>
              </li>
            ))}
          </ol>
          <h2>What if the rules were different?</h2>
          <form className={css.form} onSubmit={check} key={replay.check.diet + replay.check.allergens.join()}>
            <label>Diet
              <select name="diet" defaultValue={replay.check.diet}>
                <option value="veg">Veg</option><option value="jain">Jain</option><option value="eggetarian">Eggetarian</option><option value="nonveg">Non-veg</option>
              </select>
            </label>
            <label>Allergies, separated by commas<input name="allergens" defaultValue={replay.check.allergens.join(", ")} placeholder="dairy, soy" maxLength={200} /></label>
            <button className={css.run}>Check again</button>
          </form>
          <div role="status">
            <p className={`${css.score} ${replay.check.allowed ? "" : css.bad}`}>
              {replay.check.allowed ? "These dishes would be allowed" : "This order would be refused"}
            </p>
            <ul>
              {replay.check.dishes.map((d) => (
                <li key={d.dish_id}>{d.quantity} × {d.name}: {d.problems.length > 0 ? d.problems.join(" and ") : "no problem found"}</li>
              ))}
            </ul>
          </div>
        </>}
      </div>
    </main>
  );
}
