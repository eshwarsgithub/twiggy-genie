import type { NextConfig } from "next";

const config: NextConfig = {
  // These load native or WASM files at runtime, so they must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*"] },
  turbopack: { root: import.meta.dirname },
};
export default config;
