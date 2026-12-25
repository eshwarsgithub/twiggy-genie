import { setupPostgres } from "../src/db/client";

// Runs before every Vercel build. A direct connection is safer than a pooled one for changing tables.
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (url) {
  await setupPostgres(url);
  console.log("Tables are up to date and the catalogue is loaded.");
} else {
  console.warn("DATABASE_URL is not set, so no database was set up.");
}
