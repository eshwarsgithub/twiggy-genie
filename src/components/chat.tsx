"use client";

import type { DynamicToolUIPart, UIMessage } from "ai";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { dietName, itemCount, itemList, plain, rupees, type Cart, type Order, type Preview, type SearchResult, type SuggestedCart } from "./api";
import { SHOW_ORDER } from "@/agent/gate";
import { mealAt, mealName } from "@/core/meals";
import { DishArt, Icon } from "./dish";
import { describe, matchesCart, refusal, textOf, toolError, toolsOf, type Genie } from "./genie";
import { STAGES } from "./orders";
import { allowSound, pauseSpeaking, resumeSpeaking, speak, spokenReply, stopSpeaking, type VoiceState } from "./speech";
import { VoiceButton } from "./voice";

const SUGGESTIONS = ["What's good right now?", "Something spicy under ₹300, delivered within 30 minutes", "Kuch meetha chahiye", "Dinner for 4 under ₹800", "Order me something nice"];
const WORKING: Record<string, string> = {
  search_restaurants: "Searching restaurants", get_menu: "Reading the menu", add_to_cart: "Changing the cart",
  view_cart: "Looking at the cart", preview_order: "Checking the order", place_order: "Placing the order",
};
/** The order gate accepts only a plain yes, so buttons must send exactly that. */
const YES = "Yes, place the order";
const YES_ANYWAY = "Yes, order it anyway";

function ToolCall({ part }: { part: DynamicToolUIPart }) {
  const done = part.state === "output-available" || part.state === "output-error";
  const { what, detail } = done ? describe(part) : { what: `${WORKING[part.toolName] ?? "Working"}…`, detail: "" };
  return (
    <details className="tool">
      <summary>{done && !toolError(part) && <Icon name="tick" size={16} />}{what}{detail && <span>{detail}</span>}</summary>
      <code>{part.toolName}</code>
      <pre>{JSON.stringify(part.input ?? {}, null, 2)}</pre>
      {done && <pre>{JSON.stringify(part.state === "output-available" ? part.output : part.errorText, null, 2)}</pre>}
    </details>
  );
}

/** Models like to write **bold**. */
const Words = ({ text }: { text: string }) => (
  <p className="says">{text.split(/\*\*(.+?)\*\*/).map((s, i) => (i % 2 ? <strong key={i}>{s}</strong> : s))}</p>
);

/** Comes from the server's answer, so it is right even if the model describes the result wrongly. */
function Outcome({ part, orders, onCancel, onYes }: {
  part: DynamicToolUIPart; orders: Order[]; onCancel: (id: string) => void; onYes?: () => void;
}) {
  const placed = part.state === "output-available" ? (part.output as Partial<Order>) : undefined;
  if (placed?.order_id && placed.order) {
    const now = orders.find((o) => o.order_id === placed.order_id);
    return (
      <section role="status" className="card placed">
        <strong className="big">{now && now.status !== "PLACED" ? STAGES[now.status] : "Order placed"}</strong>
        <span>{itemList(placed.order.items)}, {rupees(placed.order.total)}</span>
        <span>{placed.order.restaurant_name}, {placed.order.eta_minutes} min</span>
        {now && now.history.length > 1 && <ul className="updates" aria-label="Order updates">
          {now.history.map((h) => (
            <li key={h.status}><Icon name="tick" size={18} />{STAGES[h.status]}
              <span>{new Date(h.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</span></li>
          ))}
        </ul>}
        <a className="button" href={`#orders/${placed.order_id}`}>Track order</a>
        {now?.can_cancel && <button className="button outline" onClick={() => onCancel(placed.order_id!)}>Cancel order</button>}
      </section>
    );
  }
  return (
    <section role="status" className="card">
      <strong className="big">Not ordered yet</strong>
      <span>{refusal(part)}</span>
      {onYes && toolError(part)?.extra_confirmation_id && <button className="button" onClick={onYes}>{YES_ANYWAY}</button>}
    </section>
  );
}

const Tick = ({ children }: { children: React.ReactNode }) => <li><Icon name="tick" size={19} />{children}</li>;

function PreviewCard({ preview, budget, fresh, onYes, onMore }: {
  preview: Preview; budget: number | null; fresh: boolean; onYes?: () => void; onMore?: () => void;
}) {
  const { order, safety_receipt: receipt } = preview;
  const avoided = receipt.allergens_avoided.filter((a) => !receipt.warnings.some((w) => w.includes(plain(a))));
  return (
    <section className="card" aria-label="Order preview">
      <ul className="items">
        {order.items.map((i) => (
          <li key={i.dish_id}>
            <DishArt dish={i.name} />
            <span><strong>{i.quantity} × {i.name}</strong>
              Allergens: {receipt.dishes.find((d) => d.dish_id === i.dish_id)?.allergens_listed.replaceAll("_", " ")}</span>
            {order.items.length > 1 && <span>{rupees(i.line_total)}</span>}
          </li>
        ))}
      </ul>
      <p>{order.restaurant_name}, {order.eta_minutes} min to {order.delivery_address}</p>
      <ul className="checks" aria-label="Safety receipt">
        <Tick>Fits your {dietName(receipt.diet).toLowerCase()} diet</Tick>
        {avoided.length > 0 && <Tick>No {avoided.map(plain).join(" or ")} listed</Tick>}
        {budget !== null && order.total <= budget && <Tick>Within your {rupees(budget)} budget</Tick>}
        {[...receipt.warnings, ...preview.extra_confirmation_reasons].map((w) => <li key={w} className="warning">{w}</li>)}
      </ul>
      <p className="total">Total <strong>{rupees(order.total)}</strong></p>
      {!fresh && <p className="warning">Your cart has changed since this preview.</p>}
      {fresh && onYes && <button className="button" onClick={onYes}>{YES}</button>}
      {fresh && onMore && <button className="button outline" onClick={onMore}>Make it two</button>}
    </section>
  );
}

/** Complete carts for a group. The totals come from the server, not from the model. */
function CartChoices({ carts, onPick }: { carts: SuggestedCart[]; onPick?: (cart: SuggestedCart) => void }) {
  return (
    <ul className="choices" aria-label="Carts that fit">
      {carts.map((c) => (
        <li key={c.restaurant_id} className="card">
          <p className="total"><span>{c.restaurant_name}<br />{c.eta_minutes} min</span><strong>{rupees(c.total)}</strong></p>
          <span>{c.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</span>
          {onPick && <button className="button outline" onClick={() => onPick(c)}>Choose this</button>}
        </li>
      ))}
    </ul>
  );
}

function LiveCart({ cart, reviewing, busy, onSet, onReview }: {
  cart: Cart; reviewing: boolean; busy: boolean; onSet: (dishId: string, quantity: number) => void; onReview: () => void;
}) {
  const count = itemCount(cart.items);
  return (
    <section className="live-cart" aria-label="Your cart">
      <details>
        <summary>Your cart: {count} {count === 1 ? "item" : "items"}, {rupees(cart.total)}</summary>
        <p>{cart.restaurant_name}{cart.eta_minutes !== null && `, about ${cart.eta_minutes} min`}</p>
        <ul>
          {cart.items.map((i) => (
            <li key={i.dish_id}>
              <span>{i.name}<br />{rupees(i.line_total)}</span>
              <span className="stepper">
                <button aria-label={`One less ${i.name}`} onClick={() => onSet(i.dish_id, i.quantity - 1)}>−</button>
                {i.quantity}
                <button aria-label={`One more ${i.name}`} onClick={() => onSet(i.dish_id, i.quantity + 1)}>+</button>
              </span>
            </li>
          ))}
        </ul>
      </details>
      {cart.over_budget && <p>Over your {rupees(cart.budget!)} budget</p>}
      {cart.warnings.map((w) => <p key={w}>{w}</p>)}
      {!reviewing && <button className="button yellow" disabled={busy} onClick={onReview}>Review order</button>}
    </section>
  );
}

const previewIn = (tools: DynamicToolUIPart[]) => tools
  .filter((p) => p.toolName === "preview_order" && p.state === "output-available" && !toolError(p)).at(-1)?.output as Preview | undefined;

/** Plays one reply. Pausing keeps the place. */
function Listen({ state, onClick }: { state: VoiceState; onClick: () => void }) {
  const label = { off: "Listen", failed: "Listen", loading: "Loading…", speaking: "Pause", paused: "Resume" }[state];
  return (
    <button className="listen" onClick={onClick}>
      <Icon name={state === "speaking" ? "pause" : state === "loading" ? "sound" : "play"} size={18} />{label}</button>
  );
}

function Message({ message, last, fresh, genie, budget, orders, voice, onListen, onCancel }: {
  voice: VoiceState; onListen: () => void;
  message: UIMessage; last: boolean; fresh: boolean; genie: Genie; budget: number | null; orders: Order[]; onCancel: (id: string) => void;
}) {
  if (message.role === "user") return <p className="you">{textOf(message)}</p>;
  const tools = toolsOf(message);
  const preview = previewIn(tools);
  const carts = tools.filter((p) => p.toolName === "search_restaurants" && p.state === "output-available" && !toolError(p))
    .map((p) => (p.output as SearchResult).suggested_carts ?? []).findLast((c) => c.length > 0);
  const changedCart = tools.some((p) => p.toolName === "add_to_cart");
  const attempt = tools.filter((p) => p.toolName === "place_order" && p.state.startsWith("output-")).at(-1);
  const canAnswer = last && !genie.busy;
  const yes = canAnswer ? () => genie.say(YES) : undefined;
  const single = preview && itemCount(preview.order.items) === 1;
  return (
    <article>
      {tools.map((part) => <ToolCall key={part.toolCallId} part={part} />)}
      {textOf(message) && <Words text={textOf(message)} />}
      {!(last && genie.busy) && spokenReply(message) && <Listen state={voice} onClick={onListen} />}
      {carts && !changedCart && !preview && <CartChoices carts={carts}
        onPick={canAnswer ? (c) => genie.say(`I'll take the ${rupees(c.total)} cart from ${c.restaurant_name}`) : undefined} />}
      {attempt && <Outcome part={attempt} orders={orders} onCancel={onCancel} onYes={canAnswer && fresh ? () => genie.say(YES_ANYWAY) : undefined} />}
      {preview && <PreviewCard preview={preview} budget={budget} fresh={!last || fresh} onYes={yes}
        onMore={canAnswer && single ? () => genie.say("Make it two") : undefined} />}
    </article>
  );
}

export function Chat({ genie, cart, budget, orders, onSet, onCancel, onNew }: {
  genie: Genie; cart: Cart | null; budget: number | null; orders: Order[];
  onSet: (dishId: string, quantity: number) => void; onCancel: (id: string) => void; onNew: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [voiceProblem, setVoiceProblem] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const { messages, busy, problem, say } = genie;

  // Speaking to Genie turns its voice on.
  const [aloud, setAloud] = useState(false);
  const [voice, setVoice] = useState<{ id: string; state: VoiceState }>({ id: "", state: "off" }); // One reply at a time.
  const voiceOf = (message: UIMessage) => (message.id === voice.id ? voice.state : "off");
  function play(message: UIMessage) {
    void speak(spokenReply(message), (state) => setVoice({ id: message.id, state }));
  }
  const wasBusy = useRef(false);
  useEffect(() => {
    const last = messages.at(-1);
    if (busy && !wasBusy.current) hush(); // A new message was sent.
    if (wasBusy.current && !busy && aloud && !problem && last?.role === "assistant") play(last);
    wasBusy.current = busy;
  }, [busy, aloud, problem, messages]);
  useEffect(() => stopSpeaking, []);
  function toggleVoice() {
    setAloud(!aloud);
    if (aloud) return pause();
    if (voice.state === "paused") return resume();
    if (voice.state === "speaking" || voice.state === "loading") return; // Started with its own button.
    allowSound();
    // Read the reply on screen now. Otherwise the button seems to do nothing until the next one.
    const last = messages.at(-1);
    if (!busy && !problem && last?.role === "assistant") play(last);
  }
  function listen(message: UIMessage) {
    const state = voiceOf(message);
    if (state === "speaking" || state === "loading") return pause();
    if (state === "paused") return resume();
    hush();
    allowSound();
    play(message);
  }
  function pause() {
    if (voice.state !== "speaking" || !pauseSpeaking()) hush();
  }
  function resume() {
    resumeSpeaking().catch(() => setVoice({ ...voice, state: "failed" }));
  }
  function hush() {
    stopSpeaking();
    setVoice({ id: "", state: "off" });
  }

  // Each new status of an order makes its card longer.
  const updates = orders.reduce((sum, o) => sum + o.history.length, 0);

  useEffect(() => {
    const box = list.current!;
    const toEnd = () => box.scrollTo({ top: box.scrollHeight });
    toEnd();
    // The cart bar below can grow and would otherwise cover the newest reply and its buttons.
    const resized = new ResizeObserver(toEnd);
    resized.observe(box);
    return () => resized.disconnect();
  }, [messages, busy, problem, voiceProblem, updates]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    say(draft);
    setDraft("");
  }

  // True while the last reply is already asking for a yes, so the cart bar need not offer a review as well.
  const lastTools = messages.length === 0 ? [] : toolsOf(messages.at(-1)!);
  const asking = previewIn(lastTools) !== undefined || lastTools.some((p) => toolError(p)?.extra_confirmation_id);
  // A yes, first or second, is for the order last shown. If the cart is different now, it must be shown again.
  const shown = previewIn(messages.flatMap(toolsOf));
  const fresh = shown === undefined || matchesCart(shown, cart);

  return (
    <aside className="chat" aria-label="Chat with Genie">
      <div className="chat-top">
        <h2>Ask Genie</h2>
        <span>
          <button className={`speaker ${aloud ? "on" : ""}`} aria-pressed={aloud} aria-label="Read new replies aloud" title="Read new replies aloud" onClick={toggleVoice}>
            <Icon name="sound" size={22} />{aloud ? "Voice on" : "Voice off"}</button>
          {messages.length > 0 && <button className="link" onClick={() => { hush(); onNew(); }}>New chat</button>}
        </span>
      </div>
      <div className="messages" aria-live="polite" ref={list}>
        {messages.length === 0 && <div className="starters">
          <p className="says">It's time for {mealName(mealAt(new Date()))}. What do you feel like eating?</p>
          {SUGGESTIONS.map((s) => <button key={s} disabled={busy} onClick={() => say(s)}>{s}</button>)}
        </div>}
        {messages.map((message, index) => (
          <Message key={message.id} message={message} last={index === messages.length - 1} fresh={fresh}
            genie={genie} budget={budget} orders={orders} voice={voiceOf(message)} onListen={() => listen(message)} onCancel={onCancel} />
        ))}
        {busy && <p className="thinking">Genie is working…</p>}
        {voiceProblem && <p role="alert" className="error">{voiceProblem}</p>}
        {voice.state === "failed" && <p role="alert" className="error">Your browser couldn't play the voice. You can read the reply above.</p>}
        {problem && <p role="alert" className="error">{problem}</p>}
      </div>
      {cart && cart.items.length > 0 && <LiveCart cart={cart} reviewing={asking && fresh} busy={busy} onSet={onSet}
        onReview={() => say(SHOW_ORDER)} />}
      <form className="composer" onSubmit={submit}>
        <input aria-label="Message Genie" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000}
          placeholder={messages.length ? "Something less spicy" : "Spicy veg dinner under ₹300"} />
        <VoiceButton onStart={() => { hush(); allowSound(); setAloud(true); }} onText={setDraft} onProblem={setVoiceProblem} />
        <button aria-label="Send" disabled={busy || !draft.trim()}><Icon name="send" size={24} /></button>
      </form>
    </aside>
  );
}
