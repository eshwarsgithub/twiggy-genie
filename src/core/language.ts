/** Common in Hinglish and not English words, so "main", "do" and "to" are left out. */
const HINGLISH = /\b(?:hai|hain|hoon|aap|aapka|mujhe|mera|mere|mein|kya|kaun|kaunsa|kitna|nahi|nahin|haan|ji|ke|ka|ki|ko|liye|kuch|kar|karo|kardo|doon|chahiye|andar|teekha|meetha|khana|khane|mangwa|mangao|bhai|bhaiya|aur|wala|wali|accha|acha|sasta|jaldi|yeh|woh)\b/gi;

export type Language = "english" | "hinglish" | "hindi";

/** The language of a message, or null if it is in a script we have no fixed sentences for. */
export function languageOf(text: string): Language | null {
  if (/\p{Script=Devanagari}/u.test(text)) return "hindi";
  if (/(?!\p{Script=Latin})\p{L}/u.test(text)) return null;
  return new Set(text.toLowerCase().match(HINGLISH) ?? []).size >= 2 ? "hinglish" : "english";
}
