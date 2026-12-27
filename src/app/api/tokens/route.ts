import { RuleError } from "@/core/errors";
import type { Db } from "@/db/client";
import { bearerToken, sessionToken, userRoute } from "@/http/api";
import { issueToken, isWebsiteSession, revokeMcpTokens } from "@/services/accounts";

async function onlyFromWebsite(db: Db, request: Request) {
  const token = bearerToken(request) ?? sessionToken(request);
  if (!token || !(await isWebsiteSession(db, token))) {
    throw new RuleError("LOG_IN_ON_WEBSITE", "Log in on the website to manage tokens.", 403);
  }
}

/** Creates a personal token for connecting Claude, Cursor or another MCP client. Shown only once. */
export const POST = userRoute(async (request, db, user) => {
  await onlyFromWebsite(db, request);
  const { token, expiresAt } = await issueToken(db, user.id, "mcp");
  return Response.json({ token, expires_at: expiresAt.toISOString() }, { status: 201 });
});

/** Disconnects every assistant this user has connected. */
export const DELETE = userRoute(async (request, db, user) => {
  await onlyFromWebsite(db, request);
  return { revoked: await revokeMcpTokens(db, user.id) };
});
