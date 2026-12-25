import { userRoute } from "@/http/api";
import { TOOLS } from "@/mcp/tools";

/** GET /api/restaurants?query=dosa&max_price=300&veg_only=true */
export const GET = userRoute(async (request, db, user) => {
  const tool = TOOLS.search_restaurants!;
  const values = [...new URL(request.url).searchParams].map(([key, value]) => {
    if (key === "exclude_allergens") return [key, value.split(",")];
    if (value === "true" || value === "false") return [key, value === "true"];
    const isText = key === "query" || key === "cuisine" || key === "city";
    return [key, isText || value.trim() === "" ? value : Number(value)];
  });
  return tool.run(db, user, tool.input.parse(Object.fromEntries(values)));
});
