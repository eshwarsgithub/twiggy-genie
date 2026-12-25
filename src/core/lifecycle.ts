/**
 * The order-status simulator. An order's status is worked out from the time since it was
 * placed, so there is no background job that could stop running on serverless hosting.
 * The timeline is shortened so that a full delivery can be watched in five minutes.
 */
export const TIMELINE = [
  { status: "PLACED", atSeconds: 0 },
  { status: "ACCEPTED", atSeconds: 20 },
  { status: "PREPARING", atSeconds: 90 },
  { status: "OUT_FOR_DELIVERY", atSeconds: 180 },
  { status: "DELIVERED", atSeconds: 300 },
] as const;
export type OrderStatus = (typeof TIMELINE)[number]["status"] | "CANCELLED";

export function orderProgress(placedAt: Date, cancelledAt: Date | null, now: Date) {
  const until = cancelledAt ?? now;
  const elapsed = (until.getTime() - placedAt.getTime()) / 1000;
  const reached = TIMELINE.filter((s, i) => i === 0 || s.atSeconds <= elapsed);
  const history: { status: OrderStatus; at: string }[] = reached.map((s) => ({
    status: s.status,
    at: new Date(placedAt.getTime() + s.atSeconds * 1000).toISOString(),
  }));
  if (cancelledAt) history.push({ status: "CANCELLED", at: cancelledAt.toISOString() });
  const status = history[history.length - 1]!.status;
  return { status, history, canCancel: status === "PLACED" || status === "ACCEPTED" };
}
