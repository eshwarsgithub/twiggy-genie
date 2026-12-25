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

export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window;
export const stopSpeaking = () => { if (canSpeak()) window.speechSynthesis.cancel(); };

export function speak(text: string) {
  if (!canSpeak() || !text) return;
  stopSpeaking();
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = /\p{Script=Devanagari}/u.test(text) ? "hi-IN" : "en-IN";
  window.speechSynthesis.speak(speech);
}
