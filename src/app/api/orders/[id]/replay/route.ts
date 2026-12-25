import { userRoute } from "@/http/api";
import { replayFilters } from "@/http/schemas";
import { replayOrder } from "@/services/replay";

/** GET /api/orders/ord_1/replay?diet=jain&allergens=dairy,soy */
export const GET = userRoute(async (request, db, user, params) => {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  return replayOrder(db, user, params.id!, replayFilters.parse(query));
});
