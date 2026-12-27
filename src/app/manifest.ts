import type { MetadataRoute } from "next";
import { DESCRIPTION } from "@/site";

export default (): MetadataRoute.Manifest => ({
  name: "Twiggy Genie", short_name: "Twiggy", description: DESCRIPTION, start_url: "/", display: "standalone",
  background_color: "#ffc22e", theme_color: "#ffc22e", icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
});
