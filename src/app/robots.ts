import type { MetadataRoute } from "next";
import { SITE } from "@/site";

// /replay is not listed here: a crawler has to open it to see that it must not be indexed.
export default (): MetadataRoute.Robots => ({
  rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/mcp"] }, sitemap: `${SITE}/sitemap.xml`,
});
