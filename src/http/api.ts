import { ZodError, type z } from "zod";
import { RuleError } from "@/core/errors";
import { getDb, type Db } from "@/db/client";
import { userForToken, type User } from "@/services/accounts";

export const SESSION_COOKIE = "twiggy_session";

export function bearerToken(request: Request) {
  return request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
}

export function sessionToken(request: Request) {
  const cookies = request.headers.get("cookie") ?? "";
  return cookies.split(/;\s*/).find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1) ?? null;
}

export function sessionCookie(token: string, maxAgeSeconds: number) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export function clientIp(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

export async function readBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T>> {
  let body: unknown;
  try {
    body = JSON.parse((await request.text()) || "{}"); // With no body, the schema says which fields are missing.
  } catch {
    throw new RuleError("INVALID_JSON", "Send a JSON body.", 400);
  }
  return schema.parse(body);
}

function errorResponse(error: unknown) {
  if (error instanceof RuleError) return Response.json({ error }, { status: error.status });
  if (error instanceof ZodError) {
    const issues = error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
    return Response.json({ error: { code: "INVALID_INPUT", message: "Some fields are not valid.", issues } }, { status: 400 });
  }
  console.error(error);
  return Response.json({ error: { code: "INTERNAL", message: "Something went wrong on our side." } }, { status: 500 });
}

type Params = Record<string, string>;
type Context = { params: Promise<Params> };
type Result = Response | object;
const respond = (result: Result) => (result instanceof Response ? result : Response.json(result));

export function publicRoute(handler: (request: Request, db: Db) => Promise<Result>) {
  return async (request: Request) => {
    try {
      return respond(await handler(request, await getDb()));
    } catch (error) {
      return errorResponse(error);
    }
  };
}

/** Browsers say where a request comes from. Another site must not be able to use a visitor's cookie to change things. */
function fromAnotherSite(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  return request.method !== "GET" && !bearerToken(request) && (site === "cross-site" || site === "same-site");
}

export function userRoute(handler: (request: Request, db: Db, user: User, params: Params) => Promise<Result>) {
  return async (request: Request, context: Context) => {
    try {
      if (fromAnotherSite(request)) throw new RuleError("OTHER_SITE", "This request came from another website.", 403);
      const db = await getDb();
      const token = bearerToken(request) ?? sessionToken(request);
      const user = token ? await userForToken(db, token) : null;
      if (!user) throw new RuleError("NOT_LOGGED_IN", "Please log in.", 401);
      return respond(await handler(request, db, user, await context.params));
    } catch (error) {
      return errorResponse(error);
    }
  };
}
