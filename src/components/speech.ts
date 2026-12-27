import type { UIMessage } from "ai";
import { itemList, type Order, type Preview } from "./api";
import { refusal, textOf, toolError, toolsOf } from "./genie";

const inWords = (text: string) => text.replace(/₹\s?([\d,]+)/g, (_, n: string) => `${n.replaceAll(",", "")} rupees`);

/** What to say aloud for a reply. Order results and totals come from the server, not from the model's words. */
export function spokenReply(message: UIMessage) {
  const done = toolsOf(message).filter((p) => p.state.startsWith("output-"));
  const attempt = done.filter((p) => p.toolName === "place_order").at(-1);
  if (attempt) {
    const placed = attempt.output as Partial<Order> | undefined;
    if (placed?.order_id && placed.order) {
      return inWords(`Order placed. ${itemList(placed.order.items).replaceAll(" ×", "")} from ${placed.order.restaurant_name}, ₹${placed.order.total}.`);
    }
    const again = toolError(attempt)?.extra_confirmation_id ? " Should I order it anyway?" : "";
    return inWords(`Not ordered yet. ${refusal(attempt)}${again}`);
  }
  const preview = done.filter((p) => p.toolName === "preview_order" && !toolError(p)).at(-1)?.output as Preview | undefined;
  const words = textOf(message).replace(/[*_#`]/g, "").replace(/\p{Extended_Pictographic}\uFE0F?/gu, "").replace(/\s+/g, " ").trim();
  return inWords(preview ? `The total is ₹${preview.order.total}. ${words}` : words);
}

/** Long replies are cut after a whole sentence, so that listening does not take forever. */
export function shorten(text: string, limit = 250) {
  if (text.length <= limit) return text;
  const start = text.slice(0, limit);
  const end = Math.max(...[...start.matchAll(/[.!?।](?=\s)/g)].map((m) => m.index + 1), 0);
  return end > 0 ? start.slice(0, end) : start.slice(0, start.lastIndexOf(" "));
}

/** A moment of silence. Phones only allow sound that began with a tap, so it is played on that tap. */
const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgA==";
let player: HTMLAudioElement | undefined;
let current: AbortController | undefined;
let natural = true;

/** Call this when the user turns the voice on. */
export function allowSound() {
  player ??= new Audio();
  player.src = SILENCE;
  player.play().catch(() => {});
}

export function stopSpeaking() {
  current?.abort();
  player?.pause();
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}

/** What the voice is doing, so that the user can see it even when their speakers are off. */
export type VoiceState = "off" | "loading" | "speaking" | "failed";
type Report = (state: VoiceState) => void;

async function speakNaturally(text: string, signal: AbortSignal, report: Report) {
  const response = await fetch("/api/speech", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), signal,
  });
  if (response.status === 503) natural = false; // No key on the server: do not ask again.
  if (!response.ok) throw new Error("No natural voice");
  const url = URL.createObjectURL(await response.blob());
  if (signal.aborted) return URL.revokeObjectURL(url);
  player ??= new Audio();
  player.onended = () => { URL.revokeObjectURL(url); report("off"); };
  player.src = url;
  await player.play();
  report("speaking");
}

function speakWithBrowser(text: string, report: Report) {
  if (!window.speechSynthesis) return report("failed");
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = /\p{Script=Devanagari}/u.test(text) ? "hi-IN" : "en-IN";
  speech.onstart = () => report("speaking");
  speech.onend = () => report("off");
  speech.onerror = () => report("failed");
  window.speechSynthesis.speak(speech);
}

/** Uses the natural voice, or the browser's own voice if that fails for any reason. */
export async function speak(reply: string, onState: Report = () => {}) {
  stopSpeaking();
  const text = shorten(reply);
  if (!text) return;
  const { signal } = (current = new AbortController());
  // A reply that was stopped must not change what is shown for the next one.
  const report: Report = (state) => { if (!signal.aborted) onState(state); };
  report("loading");
  if (natural) {
    try {
      return await speakNaturally(text, signal, report);
    } catch { /* The browser's voice takes over below. */ }
  }
  if (!signal.aborted) speakWithBrowser(text, report);
}
