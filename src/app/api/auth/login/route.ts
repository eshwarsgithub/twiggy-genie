import { clientIp, publicRoute, readBody, sessionCookie } from "@/http/api";
import { logInBody } from "@/http/schemas";
import { issueToken, logIn, publicProfile } from "@/services/accounts";
import { limitRate } from "@/services/limits";

export const POST = publicRoute(async (request, db) => {
  const { email, password } = await readBody(request, logInBody);
  await limitRate(db, `login:${clientIp(request)}:${email.trim().toLowerCase()}`, 10, 15);
  const user = await logIn(db, email, password);
  const { token, expiresAt } = await issueToken(db, user.id, "session");
  const maxAge = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
  return Response.json({ user: publicProfile(user) }, { headers: { "Set-Cookie": sessionCookie(token, maxAge) } });
});
