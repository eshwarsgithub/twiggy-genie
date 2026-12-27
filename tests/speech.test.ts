import type { UIMessage } from "ai";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/speech/route";
import { shorten, spokenReply } from "@/components/speech";
import { openEmbeddedDb, setDb } from "@/db/client";
import { connect } from "./helpers";

/** Next's cache only works inside a running server. Like the real one, it keeps nothing when the function fails
 * and does not let the function read the request. */
const kept = new Map<string, unknown>();
let insideCache = false;
vi.mock("next/cache", () => ({ unstable_cache: (run: () => Promise<unknown>, keys: string[]) => async () => {
  const key = JSON.stringify(keys);
  if (!kept.has(key)) {
    insideCache = true;
    try { kept.set(key, await run()); } finally { insideCache = false; }
  }
  return kept.get(key);
} }));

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
  afterEach(() => { kept.clear(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  const say = (text: string, bearer = token) => {
    const request = new Request("http://twiggy.test/api/speech", {
      method: "POST", headers: { Authorization: `Bearer ${bearer}` }, body: JSON.stringify({ text }),
    });
    const { headers } = request;
    Object.defineProperty(request, "headers", { get() {
      if (insideCache) throw new Error("request.headers can't be read inside unstable_cache()");
      return headers;
    } });
    return POST(request, { params: Promise.resolve({}) });
  };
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
    for (let i = 0; i < 21; i += 1) last = (await say(`Hello ${i}`)).status;
    expect(last).toBe(429);
    expect(calls.mock.calls.length).toBeLessThanOrEqual(20);
    expect((await say("Hello 0")).status).toBe(200); // Already paid for, so the limit does not matter.
  });

  it("pays once for a sentence, whoever asks, and does not keep a failure", async () => {
    sarvam(() => new Response("busy", { status: 500 }));
    const { token: other } = await connect({ diet: "jain", allergens: [], city: "Mumbai" });
    expect((await say("Order placed.", other)).status).toBe(502);
    const calls = sarvam(() => new Response("mp3 bytes"));
    expect(await (await say("Order placed.", other)).text()).toBe("mp3 bytes");
    const { token: third } = await connect({ diet: "veg", allergens: [], city: "Pune" });
    expect(await (await say("Order placed.", third)).text()).toBe("mp3 bytes");
    expect(calls).toHaveBeenCalledTimes(1);
  });
});

describe("player", () => {
  /** Behaves like the browser's: play() and pause() keep the place, and a new src starts over. */
  class FakeAudio {
    paused = true; ended = false; currentTime = 0; #src = "";
    onplaying = () => {}; onpause = () => {}; onended = () => {};
    constructor() { audio = this; }
    get src() { return this.#src; }
    set src(url) { this.#src = url; this.currentTime = 0; this.paused = true; this.ended = false; }
    async play() { this.paused = false; this.onplaying(); }
    pause() { if (!this.paused) { this.paused = true; this.onpause(); } }
    finish() { this.ended = this.paused = true; this.onpause(); this.onended(); }
  }
  let audio: FakeAudio;
  let speech: typeof import("@/components/speech");
  let states: string[];
  const note = (state: string) => { states.push(state); };
  const server = (status = 200) => {
    const calls = vi.fn(async () => new Response("mp3", { status }));
    vi.stubGlobal("fetch", calls);
    return calls;
  };
  beforeEach(async () => {
    vi.stubGlobal("Audio", FakeAudio);
    vi.stubGlobal("window", {});
    vi.resetModules();
    speech = await import("@/components/speech");
    states = [];
  });
  afterEach(() => vi.unstubAllGlobals());

  it("pauses and resumes from the same place", async () => {
    const calls = server();
    await speech.speak("Hello.", note);
    audio.currentTime = 4;
    expect(speech.pauseSpeaking()).toBe(true);
    expect(speech.pauseSpeaking()).toBe(false);
    await speech.resumeSpeaking();
    expect(audio.currentTime).toBe(4);
    audio.finish();
    expect(states).toEqual(["loading", "speaking", "paused", "speaking", "off"]);
    expect(calls).toHaveBeenCalledTimes(1);
  });

  it("pays once for a reply, even when it is stopped while loading and played again", async () => {
    const calls = server();
    const first = speech.speak("Hello.", note);
    speech.stopSpeaking();
    await Promise.all([first, speech.speak("Hello.", note)]);
    audio.finish();
    await speech.speak("Hello.", note);
    expect(calls).toHaveBeenCalledTimes(1);
    expect(states).toEqual(["loading", "loading", "speaking", "off", "loading", "speaking"]);
  });

  it("stays quiet about a stopped reply when another one starts", async () => {
    server();
    const old: string[] = [];
    await speech.speak("One.", (s) => old.push(s));
    await speech.speak("Two.", note);
    expect(old).toEqual(["loading", "speaking"]);
    expect(states.at(-1)).toBe("speaking");
  });

  it("says so when no voice works, and tries again next time", async () => {
    server(502);
    await speech.speak("Hello.", note);
    expect(states).toEqual(["loading", "failed"]);
    const calls = server();
    await speech.speak("Hello.", note);
    expect(calls).toHaveBeenCalledTimes(1);
    expect(states.at(-1)).toBe("speaking");
  });
});
