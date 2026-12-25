import { readBody, userRoute } from "@/http/api";
import { TOOLS } from "@/mcp/tools";
import { viewCart } from "@/services/cart";

export const GET = userRoute(async (_request, db, user) => viewCart(db, user));

export const POST = userRoute(async (request, db, user) => {
  const tool = TOOLS.add_to_cart!;
  return tool.run(db, user, await readBody(request, tool.input));
});
