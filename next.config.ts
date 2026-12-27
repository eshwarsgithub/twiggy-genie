import type { NextConfig } from "next";

const config: NextConfig = {
  // These load native or WASM files at runtime, so they must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*"] },
  // The drawings hardly ever change, so browsers need not ask for them on every visit.
  headers: async () => [{ source: "/dishes/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] }],
  turbopack: { root: import.meta.dirname },
};
export default config;
