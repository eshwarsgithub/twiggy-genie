import { randomUUID } from "node:crypto";
import type { LanguageModelV4, LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { simulateReadableStream, type UIMessage } from "ai";
import { languageOf, type Language } from "@/core/language";
import { isClearYes, SHOW_ORDER } from "./gate";

/**
 * After a clear yes, or a press on "Review order", there is nothing left to decide, so no AI is used:
 * code places or previews the order and says how it went.
 * It takes the model's place for those two steps, so the reply is streamed, shown and saved like any other.
 * If something unexpected happens, such as an expired preview, the real model takes over and explains.
 */
type Result = {
  order_id?: string; confirmation_id?: string; order?: { restaurant_name: string; eta_minutes: number; total: number };
  error?: { ask_user?: string; extra_confirmation_id?: string };
};

const PLACED: Record<Language, (restaurant: string, minutes: number) => string> = {
  english: (r, m) => `Done! Your order from ${r} is placed. It should reach you in about ${m} minutes.`,
  hinglish: (r, m) => `Ho gaya! ${r} se aapka order place ho gaya hai. Lagbhag ${m} minute mein pahunch jayega.`,
  hindi: (r, m) => `हो गया! ${r} से आपका ऑर्डर प्लेस हो गया है। लगभग ${m} मिनट में पहुँच जाएगा।`,
};
const SHOWN: Record<Language, (restaurant: string, minutes: number, total: string) => string> = {
  english: (r, m, t) => `Here is your order from ${r}: ${t}, in about ${m} minutes. Shall I place this order?`,
  hinglish: (r, m, t) => `Yeh raha ${r} se aapka order: ${t}, lagbhag ${m} minute mein. Kya main yeh order place kar doon?`,
  hindi: (r, m, t) => `यह रहा ${r} से आपका ऑर्डर: ${t}, लगभग ${m} मिनट में। क्या मैं यह ऑर्डर प्लेस कर दूँ?`,
};
const ANYWAY = "Do you still want me to order it?"; // Ends the server's question. The reasons before it stay as they are.
const ASK_AGAIN: Record<Language, string> = {
  english: ANYWAY, hinglish: "Kya aap phir bhi chahte hain ki main order kar doon?", hindi: "क्या आप फिर भी यह ऑर्डर करना चाहते हैं?",
};

/** What to say about a result, or null if the model should handle it. */
export function sentenceFor(result: Result, language: Language) {
  if (result.order_id && result.order) return PLACED[language](result.order.restaurant_name, result.order.eta_minutes);
  if (result.confirmation_id && result.order) {
    const { restaurant_name: restaurant, eta_minutes: minutes, total } = result.order;
    return SHOWN[language](restaurant, minutes, `₹${total.toLocaleString("en-IN")}`);
  }
  const { ask_user: question, extra_confirmation_id: id } = result.error ?? {};
  return question && id ? question.replace(ANYWAY, ASK_AGAIN[language]) : null;
}

/** The language of the conversation. A short "yes" or a button does not change it. */
export function chatLanguage(history: UIMessage[]) {
  const said = history.filter((m) => m.role === "user").map((m) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join(""));
  return languageOf(said.findLast((text) => !isClearYes(text) && text !== SHOW_ORDER) ?? "");
}

function reply(...parts: LanguageModelV4StreamPart[]) {
  const none = { inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 0, text: 0, reasoning: 0 } };
  const unified = parts[0]!.type === "tool-call" ? "tool-calls" as const : "stop" as const;
  return { stream: simulateReadableStream<LanguageModelV4StreamPart>({ chunks: [
    { type: "stream-start", warnings: [] }, ...parts, { type: "finish", finishReason: { unified, raw: undefined }, usage: none },
  ] }) };
}

export function answerByCode(model: LanguageModelV4, language: Language, toolName: "place_order" | "preview_order"): LanguageModelV4 {
  return {
    specificationVersion: model.specificationVersion,
    provider: model.provider,
    get modelId() { return model.modelId; },
    supportedUrls: {},
    doGenerate: (options) => model.doGenerate(options),
    doStream: async (options) => {
      const last = options.prompt.at(-1);
      if (last?.role === "user") return reply({ type: "tool-call", toolCallId: randomUUID(), toolName, input: "{}" });
      const part = last?.role === "tool" ? last.content.at(-1) : undefined;
      const text = part?.type === "tool-result" && part.toolName === toolName && part.output.type === "json"
        ? sentenceFor(part.output.value as Result, language) : null;
      if (!text) return model.doStream(options);
      return reply({ type: "text-start", id: "code" }, { type: "text-delta", id: "code", delta: text }, { type: "text-end", id: "code" });
    },
  };
}
