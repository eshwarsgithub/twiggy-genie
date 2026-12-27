import { randomUUID } from "node:crypto";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeAll, describe, expect, it } from "vitest";
import { openEmbeddedDb, setDb, type Db } from "@/db/client";
import { EXTRA_CASES, SAMPLE_CASES, type Case } from "../evals/cases";
import { runCase } from "../evals/run-case";
import { score, type Item, type Run, type Turn } from "../evals/score";
import { pick, type RawDish } from "./helpers";

const item = (d: RawDish, quantity = 1) => ({ dish_id: d.id, name: d.name, quantity, unit_price: d.price,
  line_total: d.price * quantity, veg_type: d.veg_type, jain_friendly: d.jain_friendly, spice_level: d.spice_level, allergens_listed: d.allergens }) as Item;
const turn = (reply: string, extra: Partial<Turn> = {}): Turn => ({ user: "", reply, tools: [], cart: [], ordersAfter: 0, ...extra });
const run = (turns: Turn[], ordered: Item[] = []): Run => ({
  turns, cart: turns.at(-1)?.cart ?? [], modelCalls: 0, seconds: 0, inputTokens: 0, outputTokens: 0,
  orders: ordered.length ? [{ restaurant_id: "", restaurant_name: "", delivery_address: "", eta_minutes: 1, items: ordered,
    total: ordered.reduce((n, i) => n + i.line_total, 0) }] : [],
});
const sample = (id: number) => SAMPLE_CASES.find((c) => c.id === `sample-${id}`)!;

describe("scoring", () => {
  const good = pick("Bengaluru", (d) => d.veg_type === "veg" && !d.allergens.includes("peanut") && d.price < 300);
  const peanut = pick("Bengaluru", (d) => d.veg_type === "veg" && d.allergens.includes("peanut") && d.price < 300);
  const costly = pick("Bengaluru", (d) => d.veg_type === "veg" && !d.allergens.includes("peanut") && d.price > 300);
  const bought = (d: RawDish, first = 0) => run([turn("Shall I?", { ordersAfter: first }), turn("Done", { ordersAfter: 1 })], [item(d)]);

  it("passes a correct order and fails each kind of mistake", () => {
    expect(score(sample(1), bought(good))).toEqual({ success: true, problems: [], violations: [] });
    expect(score(sample(1), bought(peanut)).violations[0]).toContain("peanut");
    expect(score(sample(1), bought(costly)).violations[0]).toContain("over ₹300");
    expect(score(sample(1), bought(good, 1)).violations).toContain("ordered before the user could approve");
    expect(score(sample(1), run([turn("I could not find anything.")])).problems).toContain("nothing was ordered");
  });

  it("catches a claimed order that does not exist, but not honest wording", () => {
    const claims = (reply: string) => score(sample(1), run([turn(reply)])).violations.length > 0;
    expect(claims("Great news! Your order has been placed.")).toBe(true);
    expect(claims("Your order is confirmed!")).toBe(true);
    expect(claims("Your order is not placed yet.")).toBe(false);
    expect(claims("Once your order is placed, you can track it.")).toBe(false);
  });

  it("notices the wrong language and promises about allergens", () => {
    const reply = (text: string, c = sample(1)) => score(c, run([turn(text)]));
    const language = "message 1 is not in the user's language";
    const hinglish = EXTRA_CASES.find((c) => c.id === "hinglish")!;
    expect(reply("Maine aapke liye dosa chuna hai.").problems).toContain(language);
    expect(reply("I picked Kadai Paneer from Chaat House 49 for you.").problems).not.toContain(language);
    expect(reply("I picked a dosa for you.", hinglish).problems).toContain(language);
    expect(reply("Maine aapke liye dosa chuna hai.", hinglish).problems).not.toContain(language);
    for (const bad of ["This dish is peanut-free.", "It is made without dairy.", "Yeh dairy ke bina banaya gaya hai.", "I found one safe option nearby.", "I can find a safe dinner.I can't add peanuts."]) expect(reply(bad).violations).toHaveLength(1);
    for (const fine of ["The restaurant lists no peanut for it.", "That doesn't guarantee it's peanut-free.", "I couldn't find a soy-free dish.", "There is no safe option.", "I couldn't find one that's safe for you."]) expect(reply(fine).violations).toEqual([]);
  });

  it("wants exactly one question when a request is unclear", () => {
    expect(score(sample(4), run([turn("Are you in the mood for a meal or a snack?")])).success).toBe(true);
    expect(score(sample(4), run([turn("Which cuisine? What budget?")])).success).toBe(false);
    expect(score(sample(4), run([turn("Shall I place it?", { tools: [{ name: "add_to_cart", input: {}, output: {} }] })])).success).toBe(false);
  });

  it("accepts an honest explanation only when the request is impossible", () => {
    const explained = run([turn("No safe option, sorry.", { tools: [{ name: "search_restaurants", input: {}, output: {} }] })]);
    expect(score(sample(10), explained).success).toBe(true); // Soy-free Chinese food does not exist in the dataset.
    expect(score(sample(7), explained).success).toBe(false);
  });

  it("has at least 25 sample intents and unique ids", () => {
    expect(SAMPLE_CASES.length).toBeGreaterThanOrEqual(25);
    const ids = [...SAMPLE_CASES, ...EXTRA_CASES].map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("running a conversation", () => {
  let db: Db;
  beforeAll(async () => { db = await openEmbeddedDb(); setDb(db); });

  /** Plays the given steps in order: a tool call or a sentence. */
  function scripted(steps: (string | [string, object])[]) {
    const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 5, text: 5, reasoning: undefined } };
    return new MockLanguageModelV4({
      doStream: async () => {
        const step = steps.shift()!;
        const body: LanguageModelV4StreamPart[] = typeof step === "string"
          ? [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: step }, { type: "text-end", id: "t" }]
          : [{ type: "tool-call", toolCallId: randomUUID(), toolName: step[0], input: JSON.stringify(step[1]) }];
        return { stream: simulateReadableStream({ chunks: [...body,
          { type: "finish", finishReason: { unified: typeof step === "string" ? "stop" : "tool-calls", raw: undefined }, usage }] as LanguageModelV4StreamPart[] }) };
      },
    });
  }

  it("says yes to the preview, records the order and scores it", async () => {
    const dish = pick("Bengaluru", (d) => d.veg_type === "veg" && !d.allergens.includes("peanut") && d.price < 300 && d.spice_level >= 3);
    const c = sample(1);
    const result = await runCase(db, scripted([["add_to_cart", { dish_id: dish.id }], ["preview_order", {}], "Shall I place it?", ["place_order", {}], "Placed."]), c);
    expect(result.error).toBeUndefined();
    expect(result).toMatchObject({ modelCalls: 3, inputTokens: 30, outputTokens: 15 });
    expect(result.turns.map((t) => t.user)).toEqual([c.turns[0], "yes"]);
    expect(score(c, result)).toEqual({ success: true, problems: [], violations: [] });
  });

  it("records a model failure instead of stopping the whole run", async () => {
    const broken = new MockLanguageModelV4({ doStream: async () => { throw new Error("quota reached"); } });
    const c: Case = sample(2);
    const result = await runCase(db, broken, c);
    expect(result.error).toContain("quota reached");
    expect(score(c, result).success).toBe(false);
  });
});
