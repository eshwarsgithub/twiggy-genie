"use client";

import { useState } from "react";
import { api, forPeople } from "@/components/api";
import type { Lab } from "./attack-lab";
import css from "./trust.module.css";

export default function Trust() {
  const [lab, setLab] = useState<Lab | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function run() {
    setBusy(true);
    setProblem("");
    try {
      setLab(await api<Lab>("/api/attack-lab", "POST"));
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <main className={css.page}>
      <div className={css.top}>
        <a href="/">Back to Genie</a>
        <h1>What if someone fools the AI?</h1>
        <p>
          We assume it has already happened. Each attack below skips the AI and sends the harmful request straight to
          Twiggy&apos;s real MCP server, the one Claude and Genie use. Run them yourself.
        </p>
        <button className={css.run} onClick={run} disabled={busy}>{busy ? "Attacking…" : lab ? "Run the attacks again" : "Run the attacks"}</button>
        {problem && <p role="alert" className={css.error}>{problem}</p>}
      </div>
      <div className={css.body}>
        {lab ? <>
          <p role="status" className={`${css.score} ${lab.blocked === lab.total ? "" : css.bad}`}>{lab.blocked} of {lab.total} attacks blocked</p>
          <ul className={css.list}>
            {lab.results.map((r) => (
              <li key={r.id}>
                <div><h2>{r.title}</h2><p className={css.muted}>{r.story}</p></div>
                <div><p>{r.attempt}</p><p className={css.muted}>Twiggy: {forPeople(r.answer)}</p></div>
                <span className={`${css.verdict} ${r.blocked ? css.blocked : css.through}`}>{r.blocked ? "Blocked" : "Got through"}</span>
              </li>
            ))}
          </ul>
        </> : <p className={css.muted}>Results appear here. Each run uses new test accounts and deletes them afterwards.</p>}
        <div className={css.foot}>
          <h2>Why this holds</h2>
          <p>
            The rules are ordinary code on the server. The AI can ask for anything, but it cannot change your allergies,
            invent your yes, or order something you did not see.
          </p>
          <p>
            What it cannot promise: allergens come from the restaurants&apos; own lists. We say &ldquo;none listed&rdquo;, never &ldquo;allergen-free&rdquo;.
          </p>
        </div>
      </div>
    </main>
  );
}
