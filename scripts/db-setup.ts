import { setupPostgres } from "../src/db/client";

// Runs before every Vercel build. A direct connection is safer than a pooled one for changing tables.
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (url) {
  // Two builds can run at the same moment. The one that loses finds the work done when it tries again.
  for (let attempt = 1; ; attempt++) {
    try { await setupPostgres(url); break; } catch (error) {
      if (attempt === 3) throw error;
      console.warn("Setup failed, trying again in 5 seconds.", (error as Error).message);
      await new Promise((done) => setTimeout(done, 5000));
    }
  }
  console.log("Tables are up to date and the catalogue is loaded.");
} else {
  console.warn("DATABASE_URL is not set, so no database was set up.");
}
