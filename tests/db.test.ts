import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { openEmbeddedDb } from "@/db/client";
import { dishes } from "@/db/schema";

it("creates a local database in a folder that does not exist yet", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "twiggy-"));
  const db = await openEmbeddedDb(path.join(root, "not", "there", "yet"));
  expect(await db.select({ n: sql<number>`count(*)::int` }).from(dishes)).toEqual([{ n: 3000 }]);
  await (db as unknown as { $client: { close(): Promise<void> } }).$client.close();
  await rm(root, { recursive: true, force: true });
});
