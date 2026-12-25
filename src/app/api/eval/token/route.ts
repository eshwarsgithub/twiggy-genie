import { clientIp, publicRoute, readBody } from "@/http/api";
import { evalProfile } from "@/http/schemas";
import { createEvalUser, issueToken } from "@/services/accounts";
import { limitRate } from "@/services/limits";

/** Required by the contest: creates a fresh user with the given profile and returns an MCP token. */
export const POST = publicRoute(async (request, db) => {
  await limitRate(db, `eval:${clientIp(request)}`, 300, 60);
  const user = await createEvalUser(db, await readBody(request, evalProfile));
  const { token } = await issueToken(db, user.id, "mcp");
  return { token };
});
