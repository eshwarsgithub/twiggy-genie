import { userRoute } from "@/http/api";
import { cancelOrder } from "@/services/orders";

export const POST = userRoute(async (_request, db, user, params) => cancelOrder(db, user, params.id!));
