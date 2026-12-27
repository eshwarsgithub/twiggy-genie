import { randomUUID } from "node:crypto";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { readUIMessageStream, toUIMessageStream, type UIMessage } from "ai";
import { eq } from "drizzle-orm";
import { pendingApproval } from "../src/agent/gate";
import { runGenie } from "../src/agent/genie";
import { connectMcp } from "../src/agent/tools";
import { POST } from "../src/app/mcp/route";
import type { Db } from "../src/db/client";
import { orders } from "../src/db/schema";
import { createEvalUser, issueToken, publicProfile } from "../src/services/accounts";
import { viewCart } from "../src/services/cart";
import type { Case } from "./cases";
import type { Run, ToolCall } from "./score";

const MAX_TURNS = 5;
const DECIDE = "You choose. Please get the order ready for me to confirm.";

/** Runs one conversation with the real agent, MCP server and database. Only the web page is left out. */
export async function runCase(db: Db, model: LanguageModelV4, c: Case): Promise<Run> {
  const user = await createEvalUser(db, c.profile);
  const { token } = await issueToken(db, user.id, "mcp");
  const mcp = await connectMcp("http://evals.local/mcp", token, async (url, init) =>
    init?.method === "POST" ? POST(new Request(url, init)) : new Response(null, { status: 405 }));
  const placed = () => db.select().from(orders).where(eq(orders.userId, user.id));
  const run: Run = { turns: [], cart: [], orders: [], modelCalls: 0, seconds: 0, inputTokens: 0, outputTokens: 0 };
  const history: UIMessage[] = [];

  async function say(text: string) {
    const message: UIMessage = { id: randomUUID(), role: "user", parts: [{ type: "text", text }] };
    const started = performance.now();
    const result = await runGenie({ model, mcp, profile: publicProfile(user), history, message, userText: text });
    let failure: unknown;
    let answer: UIMessage | undefined;
    const stream = toUIMessageStream({ stream: result.stream, onError: (e) => { failure = e; return "failed"; } });
    for await (const partial of readUIMessageStream({ stream })) answer = partial;
    if (failure) throw failure;
    run.seconds += (performance.now() - started) / 1000;
    const [usage, steps] = await Promise.all([result.usage, result.steps]);
    run.modelCalls += steps.filter((s) => s.usage.inputTokens).length; // Code places an order after a yes, without a model.
    run.inputTokens += usage.inputTokens ?? 0;
    run.outputTokens += usage.outputTokens ?? 0;
    // OpenRouter reports what each call really cost, in dollars.
    for (const step of steps) {
      const { cost } = (step.providerMetadata?.openrouter?.usage ?? {}) as { cost?: number };
      if (cost !== undefined) run.cost = (run.cost ?? 0) + cost;
    }

    history.push(message, answer!);
    const tools: ToolCall[] = answer!.parts.flatMap((p) => (p.type === "dynamic-tool"
      ? [{ name: p.toolName, input: p.input, output: p.state === "output-available" ? p.output : { error: { code: p.state } } }] : []));
    const reply = answer!.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    run.cart = (await viewCart(db, user)).items;
    run.turns.push({ user: text, reply, tools, cart: run.cart, ordersAfter: (await placed()).length });
  }

  try {
    for (const text of c.turns) await say(text);
    let asked = false;
    while (c.finish && run.turns.length < MAX_TURNS && run.turns.at(-1)!.ordersAfter === 0) {
      if (pendingApproval(history)) await say("yes");
      else if (!asked) { asked = true; await say(DECIDE); } else break;
    }
  } catch (error) {
    run.error = (error as Error).message.slice(0, 200);
  }
  run.orders = (await placed()).map((o) => o.quote);
  await mcp.close();
  return run;
}
