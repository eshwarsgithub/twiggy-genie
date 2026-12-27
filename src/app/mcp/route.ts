import { bearerToken } from "@/http/api";
import { getDb } from "@/db/client";
import { handleMcp } from "@/mcp/server";
import { userForToken } from "@/services/accounts";

/** Lets clients that run in a browser connect. This is safe for any site, because cookies are never used here: only a bearer token is. */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
};

function withCors(response: Response) {
  for (const [name, value] of Object.entries(CORS)) response.headers.set(name, value);
  return response;
}

const rpcError = (message: string, status: number, headers?: HeadersInit) =>
  withCors(Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }, { status, headers }));

export async function POST(request: Request) {
  try {
    const db = await getDb();
    const token = bearerToken(request);
    const user = token ? await userForToken(db, token) : null;
    if (!user) return rpcError("Send a valid Twiggy token as a bearer token.", 401, { "WWW-Authenticate": "Bearer" });
    return withCors(await handleMcp(db, user, request));
  } catch (error) {
    console.error(error);
    return rpcError("Something went wrong on our side. Please try again.", 500);
  }
}

export const OPTIONS = () => withCors(new Response(null, { status: 204, headers: { "Access-Control-Max-Age": "86400" } }));

// Stateless servers have no session to stream from or to delete.
const notAllowed = () => rpcError("Method not allowed.", 405, { Allow: "POST, OPTIONS" });
export const GET = notAllowed;
export const DELETE = notAllowed;
