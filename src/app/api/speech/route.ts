import { clientIp, readBody, userRoute } from "@/http/api";
import { speechBody } from "@/http/schemas";
import { limitRate } from "@/services/limits";
import { sharedSpeechFor } from "@/services/voice";

const DAY = 24 * 60;

/** Turns a reply into speech. The limits count only new sentences, and keep one visitor from using up the voice credit for everyone. */
export const POST = userRoute(async (request, db, user) => {
  const { text } = await readBody(request, speechBody);
  const address = clientIp(request); // The cached function below may not read the request.
  const audio = await sharedSpeechFor(text, async () => {
    if (!process.env.SARVAM_API_KEY) return;
    await limitRate(db, `speech:${user.id}`, 20, 10);
    await limitRate(db, `speech:${address}`, 25, DAY);
    await limitRate(db, "speech:everyone", 50, DAY);
  });
  return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
});
