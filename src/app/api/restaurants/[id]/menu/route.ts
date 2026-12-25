import { userRoute } from "@/http/api";
import { getMenu } from "@/services/catalogue";

export const GET = userRoute(async (_request, db, user, params) => getMenu(db, user, params.id!));
