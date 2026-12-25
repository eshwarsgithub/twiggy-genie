import { readBody, userRoute } from "@/http/api";
import { profileChange } from "@/http/schemas";
import { publicProfile, updateProfile } from "@/services/accounts";

export const GET = userRoute(async (_request, _db, user) => ({ user: publicProfile(user) }));

export const PATCH = userRoute(async (request, db, user) => ({
  user: publicProfile(await updateProfile(db, user, await readBody(request, profileChange))),
}));
