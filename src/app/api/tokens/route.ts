import { userRoute } from "@/http/api";
import { issueToken } from "@/services/accounts";

/** Creates a personal token for connecting Claude, Cursor or another MCP client. Shown only once. */
export const POST = userRoute(async (_request, db, user) => {
  const { token, expiresAt } = await issueToken(db, user.id, "mcp");
  return Response.json({ token, expires_at: expiresAt.toISOString() }, { status: 201 });
});
