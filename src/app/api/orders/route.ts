import { readBody, userRoute } from "@/http/api";
import { TOOLS } from "@/mcp/tools";
import { listOrders } from "@/services/orders";

export const GET = userRoute(async (_request, db, user) => ({ orders: await listOrders(db, user) }));

export const POST = userRoute(async (request, db, user) => {
  const tool = TOOLS.place_order!;
  return Response.json(await tool.run(db, user, await readBody(request, tool.input)), { status: 201 });
});
