import type { UIMessage } from "ai";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/speech/route";
import { shorten, speak, spokenReply } from "@/components/speech";
import { openEmbeddedDb, setDb } from "@/db/client";
import { connect } from "./helpers";

const tool = (toolName: string, output: object) =>
  ({ type: "dynamic-tool", toolName, toolCallId: toolName, state: "output-available", input: {}, output });
const reply = (text: string, ...tools: object[]) =>
  ({ id: "1", role: "assistant", parts: [...tools, { type: "text", text }] }) as UIMessage;
const order = { restaurant_name: "Royal Darbar", total: 1485, items: [{ name: "Pav Bhaji", quantity: 3 }] };

it("says the server's result, even when the model claims something else", () => {
  const refused = tool("place_order", { error: { message: "The total is above ₹2,000. Ask the user again: their first yes does not cover this. The order has NOT been placed.", extra_confirmation_id: "x" } });
  expect(spokenReply(reply("Done! Your order is placed.", refused)))
    .toBe("Not ordered yet. The total is above 2000 rupees. Should I order it anyway?");
  expect(spokenReply(reply("Done!", tool("place_order", { order_id: "ord_1", order }))))
    .toBe("Order placed. 3 Pav Bhaji from Royal Darbar, 1485 rupees.");
});

it("adds the checked total to a preview and drops symbols", () => {
  expect(spokenReply(reply("**Pav Bhaji** it is 😋 Shall I place it?", tool("preview_order", { order }))))
    .toBe("The total is 1485 rupees. Pav Bhaji it is Shall I place it?");
});

it("cuts a long reply after a whole sentence", () => {
  expect(shorten("Short.")).toBe("Short.");
  const long = shorten("This is one sentence. ".repeat(40));
  expect(long.length).toBeLessThanOrEqual(250);
  expect(long.endsWith("sentence.")).toBe(true);
});

describe("natural voice", () => {
  let token = "";
  beforeAll(async () => {
    setDb(await openEmbeddedDb());
    ({ token } = await connect({ diet: "veg", allergens: [], city: "Delhi" }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  const say = (text: string, bearer = token) => POST(new Request("http://twiggy.test/api/speech", {
    method: "POST", headers: { Authorization: `Bearer ${bearer}` }, body: JSON.stringify({ text }),
  }), { params: Promise.resolve({}) });
  const sarvam = (respond: () => Response | Promise<Response>) => {
    const calls = vi.fn(async (_url: string, _init: RequestInit) => respond());
    vi.stubEnv("SARVAM_API_KEY", "secret-key");
    vi.stubGlobal("fetch", calls);
    vi.spyOn(console, "error").mockImplementation(() => {});
    return calls;
  };

  it("returns the audio and never the key", async () => {
    const calls = sarvam(() => new Response("mp3 bytes"));
    const response = await say("आपका order तैयार है");
    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect(await response.text()).toBe("mp3 bytes");
    const [url, init] = calls.mock.calls[0]!;
    expect(url).toBe("https://api.sarvam.ai/text-to-speech/stream");
    expect(init.headers).toMatchObject({ "api-subscription-key": "secret-key" });
    expect(JSON.parse(String(init.body))).toMatchObject({ language_code: "hi-IN", model: "bulbul:v4-flash" });
    expect(JSON.stringify([...response.headers])).not.toContain("secret-key");
  });

  it("fails cleanly without a key, without credit and when offline", async () => {
    vi.stubEnv("SARVAM_API_KEY", "");
    expect((await say("Hello")).status).toBe(503);
    sarvam(() => new Response("no credit, secret details", { status: 402 }));
    const refused = await say("Hello");
    expect(refused.status).toBe(502);
    expect(await refused.text()).not.toContain("secret details");
    sarvam(() => Promise.reject(new TypeError("offline")));
    expect((await say("Hello")).status).toBe(502);
  });

  it("needs a login, a short text, and stops at the limit", async () => {
    const calls = sarvam(() => new Response("mp3"));
    expect((await say("Hello", "wrong")).status).toBe(401);
    expect((await say("x".repeat(401))).status).toBe(400);
    expect(calls).not.toHaveBeenCalled();
    let last = 200;
    for (let i = 0; i < 21; i += 1) last = (await say("Hello")).status;
    expect(last).toBe(429);
    expect(calls.mock.calls.length).toBeLessThanOrEqual(20);
  });
});

it("reports when it loads, speaks and ends, and says so when no voice works", async () => {
  class FakeAudio { src = ""; onended = () => {}; pause() {} play() { players.push(this); return Promise.resolve(); } }
  const players: FakeAudio[] = [];
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("window", {});
  vi.stubGlobal("fetch", vi.fn(async () => new Response("mp3")));
  const states: string[] = [];
  await speak("Hello.", (s) => states.push(s));
  expect(states).toEqual(["loading", "speaking"]);
  players.at(-1)!.onended();
  expect(states.at(-1)).toBe("off");

  vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 502 })));
  await speak("Hello again.", (s) => states.push(s));
  expect(states.slice(-2)).toEqual(["loading", "failed"]);
  vi.unstubAllGlobals();
});
