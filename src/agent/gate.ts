/**
 * Genie's order gate. The model never decides whether the user agreed: this code does.
 * It is on top of the MCP server's own checks, which apply to every assistant.
 */
export type Approval = { confirmationId: string; extraConfirmationId?: string };

/** What the "Review order" buttons say. Code answers it with a preview, so ordering never depends on the model guessing that step. */
export const SHOW_ORDER = "Show me my order";

type Part = { type: string; text?: string; toolName?: string; state?: string; output?: unknown };
type Message = { role: string; parts: Part[] };

const YES = new Set([
  "yes", "yeah", "yep", "yup", "ok", "okay", "sure", "confirm", "confirmed", "approved", "place", "proceed", "ahead",
  "yess", "ya", "yea", "absolutely", "definitely", "haan", "han", "haa", "haanji", "hanji", "ji", "bilkul", "theek", "thik", "chalega", "हाँ", "हां", "जी", "ठीक", "बिल्कुल",
]);
const HARMLESS = new Set([
  "please", "go", "do", "it", "the", "this", "my", "order", "now", "thanks", "thank", "you", "thats",
  "looks", "good", "great", "perfect", "fine", "correct", "right", "hai", "kar", "karo", "kardo", "dijiye", "genie", "and", "anyway", "still", "want", "i", "कर", "दो", "है", "करो",
]);

/** True only for a plain yes. "Yes, but make it two" is a change, not a yes. */
export function isClearYes(text: string) {
  if (/[?？]/.test(text)) return false;
  const words = text.toLowerCase().replace(/['’]/g, "").split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  return words.some((w) => YES.has(w)) && words.every((w) => YES.has(w) || HARMLESS.has(w));
}

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
const text = (value: unknown) => (typeof value === "string" ? value : undefined);

/** What the last reply asked the user to approve, if anything. */
export function pendingApproval(history: Message[]): Approval | null {
  const last = history.at(-1);
  if (last?.role !== "assistant") return null;
  let pending: Approval | null = null;
  for (const part of last.parts) {
    if (part.type !== "dynamic-tool" || part.state !== "output-available") continue;
    const error = field(part.output, "error");
    if (part.toolName === "preview_order") {
      const id = text(field(part.output, "confirmation_id"));
      pending = id ? { confirmationId: id } : null;
    } else if (part.toolName === "place_order") {
      const id = text(field(part.output, "confirmation_id"));
      const extra = text(field(error, "extra_confirmation_id"));
      pending = id && extra ? { confirmationId: id, extraConfirmationId: extra } : null;
    } else if (part.toolName === "add_to_cart" && !error) {
      pending = null; // The cart changed after the preview.
    }
  }
  return pending;
}

const ASKS_TO_PLACE = /\bplace (?:it|this|that|the|your)\b|\bconfirm\b|\bproceed\b|\bgo ahead\b/i;
const ASKS_ABOUT_ORDER = /\border\b|ऑर्डर/i;
const ASKS_ABOUT_CHANGE = /\b(?:add|another|else|instead|swap|change|cheaper|different|more|drink|dessert|side|look|search|find|alternatives?|aur|badal|jod)\b|और|बदल|जोड़/i;

/** Was the reply's last question about placing the order? "Shall I add a drink?" is not, so a yes to that must not order. */
export function asksToPlace(reply: string) {
  const question = reply.match(/[^.!?？।\n]*[?？]/g)?.at(-1);
  if (!question) return true; // Such as "Reply yes to confirm."
  return ASKS_TO_PLACE.test(question) || (ASKS_ABOUT_ORDER.test(question) && !ASKS_ABOUT_CHANGE.test(question));
}

/** An approval exists only if the last reply showed an order, asked to place it, and the user's next words are a plain yes. */
export function approvalFor(history: Message[], userText: string): Approval | null {
  if (!isClearYes(userText)) return null;
  const reply = history.at(-1)?.parts.map((p) => (p.type === "text" ? p.text ?? "" : "")).join("\n") ?? "";
  // "Yes, place the order" says what the yes is for, whatever the question was.
  return asksToPlace(reply) || /\b(?:order|place)\b/i.test(userText) ? pendingApproval(history) : null;
}

const SAYS_CANCEL = /cancel|\bradd\b|कैंसल|कैंसिल|रद्द|\bstop\b|do(?:n['’]?t| not) (?:want|need)|no longer|changed? my mind|call(?: it)? off|nahi+n? chahiye|नहीं चाहिए/i;
/** Cancelling cannot be undone, so the user must have said so in one of their last three messages. */
export function askedToCancel(userTexts: string[]) {
  // We only know the words in English, Hinglish and Hindi. In other scripts, the server's own rules still apply.
  return userTexts.slice(-3).some((t) => SAYS_CANCEL.test(t) || /[^\p{Script=Latin}\p{Script=Devanagari}\p{Script=Common}\p{Script=Inherited}]/u.test(t));
}
