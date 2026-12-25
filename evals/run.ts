/**
 * npm run evals                       every case
 * npm run evals -- --only sample-1    cases whose id starts with this
 * npm run evals -- --resume           keep finished cases, for example after reaching a rate limit
 * Uses an in-memory database. Writes evals/results.json and evals/RESULTS.md.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { genieModel } from "../src/agent/model";
import { openEmbeddedDb, setDb } from "../src/db/client";
import { EXTRA_CASES, SAMPLE_CASES } from "./cases";
import { report, type Finished } from "./report";
import { runCase } from "./run-case";
import { impossible, score } from "./score";

const FILE = "evals/results.json";
const option = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
const AT_ONCE = Number(option("parallel") ?? 2);

const all = [...SAMPLE_CASES, ...EXTRA_CASES];
const wanted = all.filter((c) => c.id.startsWith(option("only") ?? ""));
const done: Finished[] = process.argv.includes("--resume") && existsSync(FILE)
  ? (JSON.parse(readFileSync(FILE, "utf8")) as Finished[]).filter((f) => !f.run.error) : [];
const queue = wanted.filter((c) => !done.some((f) => f.id === c.id));

const models = new Set<string>();
genieModel(); // Fails now, with a clear message, if no key is set.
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
const text = report(done, new Date());
writeFileSync("evals/RESULTS.md", text);
console.log(`\n${text}`);
process.exit(0);
