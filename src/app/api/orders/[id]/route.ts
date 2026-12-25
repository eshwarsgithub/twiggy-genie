import { userRoute } from "@/http/api";
import { trackOrder } from "@/services/orders";

export const GET = userRoute(async (_request, db, user, params) => trackOrder(db, user, params.id!));
