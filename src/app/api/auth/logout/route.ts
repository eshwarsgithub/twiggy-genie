import { publicRoute, sessionCookie, sessionToken } from "@/http/api";
import { revokeToken } from "@/services/accounts";

export const POST = publicRoute(async (request, db) => {
  const token = sessionToken(request);
  if (token) await revokeToken(db, token);
  return Response.json({ ok: true }, { headers: { "Set-Cookie": sessionCookie("", 0) } });
});
