import { RuleError } from "@/core/errors";

const URL = "https://api.sarvam.ai/text-to-speech/stream";
/** A voice made for mixed Hindi and English. Others: https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/voices */
const DEFAULT_SPEAKER = "simran_enhi_customer";
const TIMEOUT_MS = 8000;

/** Natural Indian speech from Sarvam, as MP3. When this fails, the app uses the browser's own voice. */
export async function speechFor(text: string): Promise<ReadableStream<Uint8Array>> {
  const key = process.env.SARVAM_API_KEY;
  if (!key) throw new RuleError("VOICE_NOT_CONFIGURED", "The natural voice needs a SARVAM_API_KEY.", 503);

  const response = await fetch(URL, {
    method: "POST",
    headers: { "api-subscription-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      language_code: /\p{Script=Devanagari}/u.test(text) ? "hi-IN" : "en-IN",
      model: "bulbul:v4-flash",
      speaker: process.env.SARVAM_SPEAKER || DEFAULT_SPEAKER,
      output_audio_codec: "mp3",
      speech_sample_rate: 24000,
      enable_preprocessing: true, // Reads out numbers and prices properly.
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((error: Error) => { console.error("Sarvam could not be reached:", error.name); });

  if (!response?.ok || !response.body) {
    // 402 means the credit is used up. The status is enough to tell, so the user's words are not logged.
    if (response) console.error("Sarvam refused with status", response.status);
    throw new RuleError("VOICE_UNAVAILABLE", "The natural voice is not available right now.", 502);
  }
  return response.body;
}
