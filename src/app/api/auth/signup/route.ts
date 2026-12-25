import { clientIp, publicRoute, readBody, sessionCookie } from "@/http/api";
import { signUpBody } from "@/http/schemas";
import { issueToken, publicProfile, signUp } from "@/services/accounts";
import { limitRate } from "@/services/limits";

export const POST = publicRoute(async (request, db) => {
  await limitRate(db, `signup:${clientIp(request)}`, 20, 60);
  const user = await signUp(db, await readBody(request, signUpBody));
  const { token, expiresAt } = await issueToken(db, user.id, "session");
  const maxAge = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
  return Response.json({ user: publicProfile(user) }, { status: 201, headers: { "Set-Cookie": sessionCookie(token, maxAge) } });
});
