import type { MetadataRoute } from "next";
import { SITE } from "@/site";

export default (): MetadataRoute.Sitemap => [{ url: SITE }, { url: `${SITE}/trust` }];
