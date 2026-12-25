import { readBody, userRoute } from "@/http/api";
import { TOOLS } from "@/mcp/tools";

export const POST = userRoute(async (request, db, user) => {
  const tool = TOOLS.preview_order!;
  return tool.run(db, user, await readBody(request, tool.input));
});
