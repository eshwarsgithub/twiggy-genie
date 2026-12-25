import { clientIp, readBody, userRoute } from "@/http/api";
import { speechBody } from "@/http/schemas";
import { limitRate } from "@/services/limits";
import { speechFor } from "@/services/voice";

const DAY = 24 * 60;

/** Turns a reply into speech. The limits keep one visitor from using up the voice credit for everyone. */
export const POST = userRoute(async (request, db, user) => {
  const { text } = await readBody(request, speechBody);
  if (process.env.SARVAM_API_KEY) {
    await limitRate(db, `speech:${user.id}`, 20, 10);
    await limitRate(db, `speech:${clientIp(request)}`, 40, DAY);
    await limitRate(db, "speech:everyone", 100, DAY);
  }
  return new Response(await speechFor(text), { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
});
