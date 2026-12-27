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

/** Stops for good. Playing that reply again starts from the beginning. */
export function stopSpeaking() {
  current?.abort();
  player?.pause();
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}

/** Keeps the place, for resumeSpeaking. False if there is nothing to pause: the browser's own voice can't do it on every phone. */
export function pauseSpeaking() {
  if (!player || player.paused) return false;
  player.pause();
  return true;
}
export const resumeSpeaking = async () => { await player?.play(); };

export type VoiceState = "off" | "loading" | "speaking" | "paused" | "failed";
type Report = (state: VoiceState) => void;

/** Audio of recent replies, so that playing one again is instant and uses no voice credit. */
const saved = new Map<string, Promise<string>>();
const SAVED_MAX = 20;

async function fetchAudio(text: string) {
  const response = await fetch("/api/speech", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }),
  });
  if (response.status === 503) natural = false; // No key on the server: do not ask again.
  if (!response.ok) throw new Error("No natural voice");
  return URL.createObjectURL(await response.blob());
}

/** Not cancelled when the user stops, because the audio is already paid for and they may want it again. */
function audioFor(text: string) {
  const audio = saved.get(text) ?? fetchAudio(text);
  saved.delete(text); // Added again below, so that the oldest one is always first.
  saved.set(text, audio);
  audio.catch(() => saved.delete(text));
  if (saved.size > SAVED_MAX) {
    const [oldest, old] = saved.entries().next().value!;
    saved.delete(oldest);
    old.then(URL.revokeObjectURL, () => {});
  }
  return audio;
}

async function speakNaturally(text: string, signal: AbortSignal, report: Report) {
  const url = await audioFor(text);
  if (signal.aborted) return;
  const audio = (player ??= new Audio());
  // Follows the audio itself, so that a pause from a headset or a phone call shows as well.
  audio.onplaying = () => report("speaking");
  audio.onpause = () => { if (audio.paused && !audio.ended) report("paused"); };
  audio.onended = () => report("off");
  audio.src = url;
  await audio.play().catch((error: Error) => {
    if (error.name !== "AbortError") throw error; // Paused before it began. That is not a failure.
  });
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
