"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type DynamicToolUIPart, type UIMessage } from "ai";
import { useEffect } from "react";
import { rupees, type Cart, type Item, type Order, type Preview, type SearchResult } from "./api";

export const textOf = (message: UIMessage) => message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
export const toolsOf = (message: UIMessage) => message.parts.filter((p): p is DynamicToolUIPart => p.type === "dynamic-tool");
type ToolError = { message: string; extra_confirmation_id?: string };
export const toolError = (part: DynamicToolUIPart): ToolError | undefined =>
  part.state === "output-error" ? { message: part.errorText }
    : (part.output as { error?: ToolError } | undefined)?.error;
/** The refusal without the words that are meant for the model. */
export const refusal = (part: DynamicToolUIPart) => (toolError(part)?.message ?? "").split(/ (?:Ask the user|Call preview_order)/)[0]!;

/** The chat's state. It lives above the screens, so a reply keeps arriving while the user looks at a menu. */
export function useGenie(id: string, initial: UIMessage[], onToolDone: () => void) {
  const { messages, sendMessage, status, error } = useChat({
    id,
    messages: initial,
    transport: new DefaultChatTransport({
      api: "/api/chat",
      // The server keeps the history, so only the new words are sent.
      prepareSendMessagesRequest: ({ messages: all }) => ({ body: { id, text: textOf(all.at(-1)!) } }),
    }),
  });
  const busy = status === "submitted" || status === "streaming";
  const toolsDone = messages.flatMap(toolsOf).filter((p) => p.state === "output-available").length;
  useEffect(onToolDone, [toolsDone, onToolDone]);

  let problem = error?.message;
  try { problem = JSON.parse(problem ?? "").error.message; } catch { /* Not an API error body. */ }

  const say = (text: string) => { if (text.trim() && !busy) void sendMessage({ text: text.trim() }); };
  return { messages, busy, problem, say };
}
export type Genie = ReturnType<typeof useGenie>;

/** What Genie last found, with the search it used. */
export function latestSearch(messages: UIMessage[]) {
  for (const part of messages.flatMap(toolsOf).reverse()) {
    if (part.toolName !== "search_restaurants" || part.state !== "output-available" || toolError(part)) continue;
    const result = part.output as SearchResult;
    if (result.restaurants.length > 0) return { result, filters: (part.input ?? {}) as Record<string, unknown> };
  }
  return null;
}

/** A preview can be approved only while the cart is still the one it described. */
export function matchesCart(preview: Preview, cart: Cart | null) {
  if (!cart) return true; // Not loaded. The server checks again anyway.
  const key = (items: Item[]) => items.map((i) => `${i.dish_id}:${i.quantity}`).sort().join();
  return key(preview.order.items) === key(cart.items) && preview.order.total === cart.total;
}

export type Step = { who: "You" | "Genie" | "Code"; what: string; detail: string };

/** One line for a finished tool call: who decided it, and what came of it. */
export function describe(part: DynamicToolUIPart): Step {
  const input = (part.input ?? {}) as Record<string, unknown>;
  const output = (part.output ?? {}) as Record<string, unknown>;
  const refused = toolError(part);
  if (refused) {
    const what = part.toolName === "place_order" ? "Did not place it yet" : part.toolName === "add_to_cart" ? "Kept a dish out of the cart" : "Stopped a step";
    return { who: "Code", what, detail: refusal(part) };
  }
  switch (part.toolName) {
    case "search_restaurants": {
      const { total_restaurants: total } = output as SearchResult;
      return { who: "Genie", what: "Searched for food", detail: `${total} ${total === 1 ? "restaurant fits" : "restaurants fit"}` };
    }
    case "get_menu": return { who: "Genie", what: "Read a menu", detail: (output as { restaurant?: { name: string } }).restaurant?.name ?? "" };
    case "add_to_cart": {
      const cart = output as Cart;
      const item = cart.items?.find((i) => i.dish_id === input.dish_id);
      return item
        ? { who: "Genie", what: `Put ${item.quantity} × ${item.name} in the cart`, detail: "Allowed by your diet and allergy rules" }
        : { who: "Genie", what: "Took a dish out of the cart", detail: `Cart is now ${rupees(cart.total ?? 0)}` };
    }
    case "view_cart": return { who: "Genie", what: "Looked at the cart", detail: rupees((output as Cart).total ?? 0) };
    case "preview_order": return { who: "Code", what: "Checked and priced the order", detail: `${rupees((output as Preview).order.total)}, rules and opening hours checked` };
    case "place_order": return { who: "Code", what: "Placed the order", detail: "Your yes matched this exact order" };
    case "track_order": return { who: "Genie", what: "Checked the order", detail: "" };
    case "cancel_order": return { who: "Code", what: "Cancelled the order", detail: "" };
    default: return { who: "Genie", what: part.toolName, detail: "" };
  }
}

const placedId = (message: UIMessage) => toolsOf(message)
  .filter((p) => p.toolName === "place_order" && p.state === "output-available")
  .map((p) => (p.output as Partial<Order>).order_id).find(Boolean);

/** Everything in this chat that led to one order. Empty if it was ordered somewhere else. */
export function storyOf(orderId: string, messages: UIMessage[]): Step[] {
  const end = messages.findIndex((m) => placedId(m) === orderId);
  if (end < 0) return [];
  const start = messages.slice(0, end).findLastIndex((m) => placedId(m)) + 1;
  return messages.slice(start, end + 1).flatMap((message): Step[] =>
    message.role === "user"
      ? [{ who: "You", what: `“${textOf(message)}”`, detail: "" }]
      : toolsOf(message).filter((p) => p.state.startsWith("output-")).map(describe));
}
