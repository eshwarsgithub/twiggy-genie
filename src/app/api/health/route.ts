import { sql } from "drizzle-orm";
import { publicRoute } from "@/http/api";
import { dishes } from "@/db/schema";

export const GET = publicRoute(async (_request, db) => {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(dishes);
  return { ok: row!.n > 0, dishes: row!.n };
});
