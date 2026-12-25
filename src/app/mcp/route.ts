import { bearerToken } from "@/http/api";
import { getDb } from "@/db/client";
import { handleMcp } from "@/mcp/server";
import { userForToken } from "@/services/accounts";

const rpcError = (message: string, status: number, headers?: HeadersInit) =>
  Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }, { status, headers });

export async function POST(request: Request) {
  try {
    const db = await getDb();
    const token = bearerToken(request);
    const user = token ? await userForToken(db, token) : null;
    if (!user) return rpcError("Send a valid Twiggy token as a bearer token.", 401, { "WWW-Authenticate": "Bearer" });
    return await handleMcp(db, user, request);
  } catch (error) {
    console.error(error);
    return rpcError("Something went wrong on our side. Please try again.", 500);
  }
}

// Stateless servers have no session to stream from or to delete.
const notAllowed = () => rpcError("Method not allowed.", 405, { Allow: "POST" });
export const GET = notAllowed;
export const DELETE = notAllowed;
