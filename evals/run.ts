/**
 * npm run evals                       every case
 * npm run evals -- --only sample-1    cases whose id starts with this, or with one of a,b,c. Saved apart, so the published results stay as they are
 * npm run evals -- --resume           keep finished cases, for example after reaching a rate limit
 * npm run evals -- --rescore          score the saved replies again without calling the model, after changing the scorer
 * --parallel 4 runs more conversations at once. The default is 2.
 * Uses an in-memory database. Writes evals/results.json and evals/RESULTS.md.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { genieModel } from "../src/agent/model";
import { openEmbeddedDb, setDb } from "../src/db/client";
import { EXTRA_CASES, SAMPLE_CASES } from "./cases";
import { report, type Finished } from "./report";
import { runCase } from "./run-case";
import { impossible, score } from "./score";

const option = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
const partial = option("only") !== undefined && !process.argv.includes("--resume");
const FILE = partial ? "evals/partial.json" : "evals/results.json";
const AT_ONCE = Number(option("parallel") ?? 2);

const all = [...SAMPLE_CASES, ...EXTRA_CASES];
const wanted = all.filter((c) => (option("only") ?? "").split(",").some((start) => c.id.startsWith(start)));
const rescore = process.argv.includes("--rescore");
if (rescore && !existsSync(FILE)) {
  console.error(`There are no saved replies in ${FILE} to score. Run npm run evals first.`);
  process.exit(1);
}
const done: Finished[] = (rescore || process.argv.includes("--resume")) && existsSync(FILE)
  ? (JSON.parse(readFileSync(FILE, "utf8")) as Finished[]).filter((f) => !f.run.error) : [];
if (rescore) for (const f of done) Object.assign(f, score(all.find((c) => c.id === f.id)!, f.run));
const queue = rescore ? [] : wanted.filter((c) => !done.some((f) => f.id === c.id));

const models = new Set<string>();
if (!rescore) genieModel(); // Fails now, with a clear message, if no key is set.
const db = await openEmbeddedDb();
setDb(db);

async function worker() {
  for (let c = queue.shift(); c; c = queue.shift()) {
    const model = genieModel();
    const run = await runCase(db, model, c);
    models.add(model.modelId);
    const result = score(c, run);
    done.push({ id: c.id, text: c.turns.join(" / "), impossible: impossible(c), model: model.modelId, run, ...result });
    done.sort((a, b) => all.findIndex((x) => x.id === a.id) - all.findIndex((x) => x.id === b.id));
    writeFileSync(FILE, JSON.stringify(done, null, 1));
    console.log(`${result.success ? "PASS" : "FAIL"}  ${c.id}  ${[...result.violations, ...result.problems].join("; ")}`);
  }
}
await Promise.all(Array.from({ length: AT_ONCE }, worker));
if (rescore) writeFileSync(FILE, JSON.stringify(done, null, 1));
// Scoring again does not make an old run a new one, so the report keeps the date of the replies.
const ranAt = rescore ? /Run on (\S+)/.exec(readFileSync("evals/RESULTS.md", "utf8"))?.[1] : undefined;
const text = report(done, ranAt ? new Date(`${ranAt}T12:00:00+05:30`) : new Date());
if (!partial) writeFileSync("evals/RESULTS.md", text);
console.log(`\n${text}`);
process.exit(0);
