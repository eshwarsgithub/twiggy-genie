"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type DynamicToolUIPart, type UIMessage } from "ai";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { rupees, type Preview } from "./api";

const LABELS: Record<string, string> = {
  search_restaurants: "Searched restaurants", get_menu: "Read a menu", add_to_cart: "Changed the cart",
  view_cart: "Checked the cart", preview_order: "Prepared a preview", place_order: "Asked to place the order",
  track_order: "Checked the order", cancel_order: "Asked to cancel the order",
};
const SUGGESTIONS = ["Something spicy under ₹300, delivered within 30 minutes", "Kuch meetha chahiye", "Order me something nice"];

const textOf = (message: UIMessage) => message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
const toolsOf = (message: UIMessage) => message.parts.filter((p): p is DynamicToolUIPart => p.type === "dynamic-tool");
const errorOf = (part: DynamicToolUIPart) =>
  part.state === "output-error" ? part.errorText
    : (part.output as { error?: { message: string } } | undefined)?.error?.message;

function ToolCall({ part }: { part: DynamicToolUIPart }) {
  const done = part.state === "output-available" || part.state === "output-error";
  const error = done ? errorOf(part) : undefined;
  return (
    <details className="tool">
      <summary>{done ? (error ? "✕" : "✓") : "…"} {LABELS[part.toolName] ?? part.toolName}{error && `: ${error}`}</summary>
      <code>{part.toolName}</code>
      <pre>{JSON.stringify(part.input ?? {}, null, 2)}</pre>
      {done && <pre>{JSON.stringify(part.state === "output-available" ? part.output : part.errorText, null, 2)}</pre>}
    </details>
  );
}

/** Comes from the server's answer, so it is right even if the model describes the result wrongly. */
function Outcome({ part }: { part: DynamicToolUIPart }) {
  const order = part.output as { order_id?: string; order?: Preview["order"] } | undefined;
  if (part.state === "output-available" && order?.order_id && order.order) {
    return <p role="status" className="placed">Order placed: {order.order.restaurant_name}, {rupees(order.order.total)}</p>;
  }
  return <p role="status" className="warning">Not ordered yet. {(errorOf(part) ?? "").split(" Ask the user")[0]}</p>;
}

function PreviewCard({ preview, onYes }: { preview: Preview; onYes?: () => void }) {
  const { order, safety_receipt: receipt } = preview;
  return (
    <section className="preview" aria-label="Order preview">
      <h3>{order.restaurant_name}</h3>
      <ul>{order.items.map((i) => <li key={i.dish_id}><span>{i.quantity} × {i.name}</span><span>{rupees(i.line_total)}</span></li>)}</ul>
      <p className="total"><span>Total</span><span>{rupees(order.total)}</span></p>
      <p>About {order.eta_minutes} minutes to {order.delivery_address}</p>
      <h4>Safety receipt</h4>
      <p>Diet: {receipt.diet}. Avoiding: {receipt.allergens_avoided.join(", ") || "no allergens set"}.</p>
      <ul>{receipt.dishes.map((d) => <li key={d.dish_id}><span>{d.name}</span><span>Allergens: {d.allergens_listed}</span></li>)}</ul>
      {[...receipt.warnings, ...preview.extra_confirmation_reasons].map((w) => <p key={w} className="warning">{w}</p>)}
      {onYes && <button className="primary" onClick={onYes}>Yes, place the order</button>}
    </section>
  );
}

export function Chat({ id, initial, onToolDone }: { id: string; initial: UIMessage[]; onToolDone: () => void }) {
  const [draft, setDraft] = useState("");
  const end = useRef<HTMLDivElement>(null);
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
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages, busy]);

  const say = (text: string) => { if (text.trim() && !busy) void sendMessage({ text: text.trim() }); };
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    say(draft);
    setDraft("");
  }

  let problem = error?.message;
  try { problem = JSON.parse(problem ?? "").error.message; } catch { /* Not an API error body. */ }

  return (
    <section className="chat" aria-label="Chat with Genie">
      <div className="messages" aria-live="polite">
        {messages.length === 0 && <div className="empty">
          <p>What would you like to eat?</p>
          {SUGGESTIONS.map((s) => <button key={s} onClick={() => say(s)}>{s}</button>)}
        </div>}
        {messages.map((message, index) => {
          const isLast = index === messages.length - 1;
          const previews = toolsOf(message).filter((p) => p.toolName === "preview_order" && p.state === "output-available" && !errorOf(p));
          const preview = previews.at(-1)?.output as Preview | undefined;
          const attempt = toolsOf(message).filter((p) => p.toolName === "place_order" && p.state.startsWith("output-")).at(-1);
          return (
            <article key={message.id} className={message.role}>
              {toolsOf(message).map((part) => <ToolCall key={part.toolCallId} part={part} />)}
              {attempt && <Outcome part={attempt} />}
              {textOf(message) && <p>{textOf(message)}</p>}
              {preview && <PreviewCard preview={preview} onYes={isLast && !busy ? () => say("Yes, place the order") : undefined} />}
            </article>
          );
        })}
        {busy && <p className="thinking">Genie is working…</p>}
        {problem && <p role="alert" className="error">{problem}</p>}
        <div ref={end} />
      </div>
      <form onSubmit={submit}>
        <input aria-label="Message Genie" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000}
          placeholder="Try: spicy veg dinner under ₹300" />
        <button className="primary" disabled={busy || !draft.trim()}>Send</button>
      </form>
    </section>
  );
}
