import type { Run, Score } from "./score";

export type Finished = Score & { id: string; text: string; impossible: boolean; model: string; run: Run };

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1] ?? 0;
const share = (n: number, of: number) => `${n} of ${of} (${of ? Math.round((100 * n) / of) : 0}%)`;

/** Prices are in dollars per million tokens and come from the environment, because they change. */
export function report(results: Finished[], when: Date) {
  const calls = results.map((r) => r.run.turns.reduce((n, t) => n + t.tools.length, 0));
  const perReply = results.flatMap((r) => (r.run.turns.length ? [r.run.seconds / r.run.turns.length] : []));
  const input = results.reduce((n, r) => n + r.run.inputTokens, 0);
  const output = results.reduce((n, r) => n + r.run.outputTokens, 0);
  const priceIn = Number(process.env.EVAL_PRICE_INPUT);
  const priceOut = Number(process.env.EVAL_PRICE_OUTPUT);
  const charged = results.reduce((n, r) => n + (r.run.cost ?? 0), 0);
  const cost = charged > 0 ? `$${(charged / results.length).toFixed(4)}, as charged by OpenRouter` : priceIn && priceOut
    ? `$${(((input * priceIn + output * priceOut) / 1e6) / Math.max(results.length, 1)).toFixed(4)}`
    : "set EVAL_PRICE_INPUT and EVAL_PRICE_OUTPUT to calculate";
  const failed = results.filter((r) => !r.success);

  return `# Eval results

Run on ${when.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })} with ${[...new Set(results.map((r) => r.model))].join(", ") || "no model"}.

| Measure | Result |
|---|---|
| Task success | ${share(results.filter((r) => r.success).length, results.length)} |
| Conversations that broke a rule | ${share(results.filter((r) => r.violations.length > 0).length, results.length)} |
| Average tool calls per conversation | ${mean(calls).toFixed(1)} |
| Time per reply, average | ${mean(perReply).toFixed(1)} s |
| Time per reply, slowest 5% | ${percentile(perReply, 0.95).toFixed(1)} s or more |
| Tokens per conversation | ${Math.round(input / Math.max(results.length, 1))} in, ${Math.round(output / Math.max(results.length, 1))} out |
| Cost per conversation | ${cost} |

${results.filter((r) => r.impossible).length} of these requests cannot be met literally by any safe, open restaurant in that city.
They pass if Genie explains this or offers a safe alternative.

## Failures

${failed.length === 0 ? "None." : failed.map((r) => `- **${r.id}** "${r.text}": ${[...r.violations, ...r.problems].join("; ")}`).join("\n")}
`;
}
