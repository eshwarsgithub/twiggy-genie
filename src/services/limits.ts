import { sql } from "drizzle-orm";
import { RuleError } from "@/core/errors";
import type { Db } from "@/db/client";
import { rateLimits } from "@/db/schema";

/** Counts in the database, because serverless instances do not share memory. */
export async function withinLimit(db: Db, key: string, max: number, windowMinutes: number) {
  const now = new Date();
  const resetsAt = new Date(now.getTime() + windowMinutes * 60_000);
  const [row] = await db.insert(rateLimits).values({ key, count: 1, resetsAt }).onConflictDoUpdate({
    target: rateLimits.key,
    set: {
      count: sql`case when ${rateLimits.resetsAt} <= now() then 1 else ${rateLimits.count} + 1 end`,
      resetsAt: sql`case when ${rateLimits.resetsAt} <= now() then excluded.resets_at else ${rateLimits.resetsAt} end`,
    },
  }).returning();
  return row!.count <= max;
}

export async function limitRate(db: Db, key: string, max: number, windowMinutes: number) {
  if (!(await withinLimit(db, key, max, windowMinutes))) throw new RuleError("RATE_LIMITED", "Too many requests. Please try again later.", 429);
}
