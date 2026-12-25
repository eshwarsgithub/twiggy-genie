import { setupPostgres } from "../src/db/client";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL first. (Without it, local development uses an embedded database.)");
  process.exit(1);
}
await setupPostgres(url);
console.log("Tables are up to date and the catalogue is loaded.");
