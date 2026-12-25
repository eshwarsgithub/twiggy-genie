import { clientIp, publicRoute } from "@/http/api";
import { runAttackLab } from "@/services/attack-lab";
import { limitRate } from "@/services/limits";

export const maxDuration = 60;

/** Runs the attacks for real, every time. Public, so anyone can check our claims. */
export const POST = publicRoute(async (request, db) => {
  await limitRate(db, `attack:${clientIp(request)}`, 10, 10);
  return runAttackLab(db);
});
