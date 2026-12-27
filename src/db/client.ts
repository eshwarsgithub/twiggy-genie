import { mkdir } from "node:fs/promises";
import path from "node:path";
import { lt } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { ensureTestLogins } from "@/services/accounts";
import * as schema from "./schema";
import { seedCatalogue } from "./seed";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const MIGRATIONS = path.join(process.cwd(), "drizzle");

/** Embedded Postgres for local work and tests. Pass no folder to keep it in memory. */
export async function openEmbeddedDb(folder?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  if (folder) await mkdir(folder, { recursive: true });
  const db = drizzle(new PGlite(folder), { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  await seedCatalogue(db);
  await ensureTestLogins(db);
  return db;
}

async function openPostgres(url: string): Promise<Db> {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  return drizzle(new Pool({ connectionString: url, max: 5 }), { schema });
}

/** Creates the tables and loads the catalogue in a real Postgres database. Safe to run again. */
export async function setupPostgres(url: string) {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  await seedCatalogue(db);
  await ensureTestLogins(db);
  await db.delete(schema.tokens).where(lt(schema.tokens.expiresAt, new Date())); // They no longer work, so only take up space.
  await pool.end();
}

// Kept on globalThis so that hot reloading in development does not open a second database.
const store = globalThis as unknown as { twiggyDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (!url && process.env.VERCEL) throw new Error("DATABASE_URL is not set");
  return (store.twiggyDb ??= (url ? openPostgres(url) : openEmbeddedDb(path.join(process.cwd(), ".data", "pglite")))
    .catch((error) => {
      store.twiggyDb = undefined; // Do not remember a failure: let the next request try again.
      throw error;
    }));
}

/** Lets tests supply their own database. */
export function setDb(db: Db) {
  store.twiggyDb = Promise.resolve(db);
}
