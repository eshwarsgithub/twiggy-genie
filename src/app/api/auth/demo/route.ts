import { clientIp, publicRoute, readBody, sessionCookie } from "@/http/api";
import { demoBody } from "@/http/schemas";
import { createDemoUser, issueToken, publicProfile } from "@/services/accounts";
import { limitRate } from "@/services/limits";

/** One-click access for visitors and judges. */
export const POST = publicRoute(async (request, db) => {
  await limitRate(db, `demo:${clientIp(request)}`, 60, 60);
  const user = await createDemoUser(db, (await readBody(request, demoBody)).profile);
  const { token, expiresAt } = await issueToken(db, user.id, "session");
  const maxAge = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
  return Response.json({ user: publicProfile(user) }, { status: 201, headers: { "Set-Cookie": sessionCookie(token, maxAge) } });
});
