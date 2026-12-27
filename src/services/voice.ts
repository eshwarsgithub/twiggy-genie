import { unstable_cache } from "next/cache";
import { RuleError } from "@/core/errors";

const URL = "https://api.sarvam.ai/text-to-speech/stream";
/** A voice made for mixed Hindi and English. Others: https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/voices */
const DEFAULT_SPEAKER = "simran_enhi_customer";
const MODEL = "bulbul:v4-flash";
const TIMEOUT_MS = 8000;

/** Natural Indian speech from Sarvam, as MP3. When this fails, the app uses the browser's own voice. */
async function speechFor(text: string, speaker: string) {
  const key = process.env.SARVAM_API_KEY;
  if (!key) throw new RuleError("VOICE_NOT_CONFIGURED", "The natural voice needs a SARVAM_API_KEY.", 503);

  const response = await fetch(URL, {
    method: "POST",
    headers: { "api-subscription-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      language_code: /\p{Script=Devanagari}/u.test(text) ? "hi-IN" : "en-IN",
      model: MODEL,
      speaker,
      output_audio_codec: "mp3",
      speech_sample_rate: 24000,
      enable_preprocessing: true, // Reads out numbers and prices properly.
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((error: Error) => { console.error("Sarvam could not be reached:", error.name); });

  const audio = response?.ok ? await response.arrayBuffer().catch(() => null) : null;
  if (!audio?.byteLength) {
    // 402 means the credit is used up. The status is enough to tell, so the user's words are not logged.
    if (response) console.error("Sarvam refused with status", response.status);
    throw new RuleError("VOICE_UNAVAILABLE", "The natural voice is not available right now.", 502);
  }
  return audio;
}

/**
 * The same words always sound the same, so a sentence that anyone has heard before is not paid for again.
 * beforePaying runs only for a new sentence. If it or Sarvam fails, nothing is kept.
 */
export async function sharedSpeechFor(text: string, beforePaying: () => Promise<void>) {
  const speaker = process.env.SARVAM_SPEAKER || DEFAULT_SPEAKER;
  const saved = unstable_cache(async () => {
    await beforePaying();
    return Buffer.from(await speechFor(text, speaker)).toString("base64"); // The cache holds only text.
  }, ["speech", MODEL, speaker, text], { revalidate: false });
  return Buffer.from(await saved(), "base64");
}
