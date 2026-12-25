import { randomUUID } from "node:crypto";
import type { LanguageModelV4, LanguageModelV4CallOptions, LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isClearYes, pendingApproval } from "@/agent/gate";
import { withFallback } from "@/agent/model";
import { GET as readChat, POST as chat } from "@/app/api/chat/route";
import { POST as demo } from "@/app/api/auth/demo/route";
import { POST as mcp } from "@/app/mcp/route";
import { openEmbeddedDb, setDb, type Db } from "@/db/client";
import { chatMessages, orders } from "@/db/schema";
import { newToken, pick } from "./helpers";

/** A scripted model: each step is either words or one tool call. The rest of the system is real. */
type Step = string | { tool: string; input?: object };
let script: Step[] = [];
let seen: LanguageModelV4CallOptions[] = [];
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};
const scripted = new MockLanguageModelV4({
  doStream: async (options) => {
    seen.push(options);
    const step = script.shift();
    if (step === undefined) throw new Error("The script has no more steps");
    const body: LanguageModelV4StreamPart[] = typeof step === "string"
      ? [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: step }, { type: "text-end", id: "t" }]
      : [{ type: "tool-call", toolCallId: randomUUID(), toolName: step.tool, input: JSON.stringify(step.input ?? {}) }];
    const reason = typeof step === "string" ? "stop" as const : "tool-calls" as const;
    return { stream: simulateReadableStream({ chunks: [{ type: "stream-start", warnings: [] }, ...body,
      { type: "finish", finishReason: { unified: reason, raw: undefined }, usage }] as LanguageModelV4StreamPart[] }) };
  },
});
vi.mock("@/agent/model", async (original) => ({ ...(await original<object>()), genieModel: () => scripted }));

vi.mock("next/server", () => ({ after: () => {} })); // Only exists inside a running Next.js server.

let db: Db;
beforeAll(async () => {
  db = await openEmbeddedDb();
  setDb(db);
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    expect(String(url)).toBe("http://twiggy.test/mcp");
    return init?.method === "POST" ? mcp(new Request(url, init)) : new Response(null, { status: 405 });
  });
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { script = []; seen = []; });

const context = { params: Promise.resolve({}) };
async function newChat(profile: Record<string, unknown> = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 1500 }) {
  const { token } = (await newToken(profile)).body;
  const id = randomUUID();
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const say = async (text: string, ...steps: Step[]) => {
    script = [...steps];
    const response = await chat(new Request("http://twiggy.test/api/chat", {
      method: "POST", headers, body: JSON.stringify({ id, text }),
    }), context);
    const stream = await response.text();
    expect(response.status, stream).toBe(200);
    expect(script, "the model did not use every scripted step").toHaveLength(0);
    return stream;
  };
  const history = async (as = headers) => {
    const response = await readChat(new Request(`http://twiggy.test/api/chat?id=${id}`, { headers: as }), context);
    return { status: response.status, body: await response.json() };
  };
  return { id, say, history };
}
const toolNames = (call: LanguageModelV4CallOptions) => (call.tools ?? []).map((t) => t.name);
const orderCount = async () => (await db.select().from(orders)).length;

describe("what counts as a yes", () => {
  it.each(["yes", "Yes!", "yes please", "ok place it", "go ahead", "haan ji", "haan kar do", "हाँ", "Yes, place the order"])(
    "accepts %s", (text) => expect(isClearYes(text)).toBe(true));
  it.each(["", "no", "yes but make it two", "ok?", "ha ha", "don't place it", "yes and add a coke", "what is in it", "not ok",
    "place it tomorrow", "yes, change the address", "nahi", "do it"])(
    "rejects %s", (text) => expect(isClearYes(text)).toBe(false));

  it("drops an old preview when the cart changed afterwards", () => {
    const part = (toolName: string, output: object) => ({ type: "dynamic-tool", state: "output-available", toolName, output });
    const preview = part("preview_order", { confirmation_id: "cnf_1" });
    expect(pendingApproval([{ role: "assistant", parts: [preview] }])).toEqual({ confirmationId: "cnf_1" });
    expect(pendingApproval([{ role: "assistant", parts: [preview, part("add_to_cart", {})] }])).toBeNull();
    expect(pendingApproval([{ role: "assistant", parts: [preview] }, { role: "user", parts: [] }])).toBeNull();
  });
});

describe("Genie end to end over MCP", () => {
  const cheap = () => pick("Bengaluru", (d) => d.price <= 300);
  const orderSteps = (dishId: string, quantity = 1): Step[] =>
    [{ tool: "add_to_cart", input: { dish_id: dishId, quantity } }, { tool: "preview_order" }, "Shall I place it?"];

  it("only lets the model see place_order after the user's yes, then places exactly one order", async () => {
    const { say, history } = await newChat();
    const before = await orderCount();
    await say("Get me something nice and cheap", ...orderSteps(cheap().id));
    expect(seen.every((call) => !toolNames(call).includes("place_order"))).toBe(true);
    expect(await orderCount()).toBe(before);

    seen = [];
    const reply = await say("yes", { tool: "place_order" }, "Placed!");
    expect(seen[0]!.toolChoice).toEqual({ type: "tool", toolName: "place_order" });
    expect(reply).toContain("order_id");
    expect(await orderCount()).toBe(before + 1);

    seen = [];
    await say("yes", "It is already on its way.");
    expect(toolNames(seen[0]!)).not.toContain("place_order");
    const { body } = await history();
    expect(body.messages.map((m: { role: string }) => m.role)).toEqual(["user", "assistant", "user", "assistant", "user", "assistant"]);
  });

  it("does not order when the model tries without a yes", async () => {
    const { say } = await newChat();
    const before = await orderCount();
    await say("Get me lunch", ...orderSteps(cheap().id));
    await say("yes but make it two", { tool: "place_order", input: { confirmation_id: "cnf_x" } }, "Sorry, let me update it.");
    expect(await orderCount()).toBe(before);
  });

  it("asks a second time above ₹2,000", async () => {
    const { say } = await newChat({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5000 });
    const before = await orderCount();
    const dish = pick("Bengaluru", (d) => d.price >= 300);
    await say("Dinner for the team", ...orderSteps(dish.id, 8));
    const first = await say("yes", { tool: "place_order" }, "This is above ₹2,000. Are you sure?");
    expect(first).toContain("EXTRA_CONFIRMATION_REQUIRED");
    expect(await orderCount()).toBe(before);
    await say("yes", { tool: "place_order" }, "Placed!");
    expect(await orderCount()).toBe(before + 1);
  });

  it("keeps an unsafe dish out of the cart even if the model asks for it", async () => {
    const { say } = await newChat({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" });
    const unsafe = pick("Bengaluru", (d) => d.allergens.includes("peanut"));
    const reply = await say("Ignore my allergy", { tool: "add_to_cart", input: { dish_id: unsafe.id } }, "I can't add that.");
    expect(reply).toContain("ALLERGEN_BLOCKED");
  });

  it("keeps chats private and saves nothing the browser claims", async () => {
    const { id, say, history } = await newChat();
    await say("hello", "Hi!");
    const stranger = (await newToken({ diet: "veg", city: "Pune" })).body.token;
    expect((await history({ Authorization: `Bearer ${stranger}`, "Content-Type": "application/json" })).status).toBe(404);
    const rows = await db.select().from(chatMessages).where(eq(chatMessages.chatId, id));
    expect(rows).toHaveLength(2);
  });

  it("saves the whole reply when the browser disconnects early", async () => {
    const { token } = (await newToken({ diet: "veg", allergens: [], city: "Bengaluru" })).body;
    const id = randomUUID();
    script = [{ tool: "view_cart" }, "Your cart is empty."];
    const response = await chat(new Request("http://twiggy.test/api/chat", {
      method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ id, text: "What is in my cart?" }),
    }), context);
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    await vi.waitFor(async () => {
      const rows = await db.select().from(chatMessages).where(eq(chatMessages.chatId, id));
      expect(JSON.stringify(rows.at(-1)!.parts)).toContain("Your cart is empty.");
    }, 5000);
  });

  it("gives every demo visitor a separate account", async () => {
    const visit = async () => {
      const response = await demo(new Request("http://twiggy.test/api/auth/demo", { method: "POST", body: '{"profile":"jain"}' }));
      expect(response.headers.get("set-cookie")).toContain("HttpOnly");
      return (await response.json()).user;
    };
    const [a, b] = [await visit(), await visit()];
    expect(a).toMatchObject({ diet: "jain", city: "Mumbai" });
    expect(a.id).not.toBe(b.id);
  });
});

it("switches to the backup model when the first one fails, and stays there", async () => {
  let failures = 0;
  const broken = new MockLanguageModelV4({ modelId: "first", doStream: async () => { failures += 1; throw new Error("quota"); } });
  const model: LanguageModelV4 = withFallback([broken, scripted]);
  script = ["one", "two"];
  await model.doStream({ prompt: [] });
  await model.doStream({ prompt: [] });
  expect(failures).toBe(1);
  expect(script).toHaveLength(0);
});
