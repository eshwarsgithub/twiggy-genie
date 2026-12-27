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

/** What to draw for an order. The two rider steps fall inside PREPARING, so the official statuses do not change. */
export type Scene = { step: "sent" | "kitchen" | "cooking" | "to_restaurant" | "collecting" | "riding" | "arrived"; progress: number };
const RIDER_SETS_OFF = 125;
const RIDER_WAITS = 155;

export function sceneAt(status: OrderStatus, elapsed: number): Scene | null {
  const part = (from: number, to: number) => Math.min(Math.max((elapsed - from) / (to - from), 0), 1);
  switch (status) {
    case "PLACED": return { step: "sent", progress: 0 };
    case "ACCEPTED": return { step: "kitchen", progress: 0 };
    case "PREPARING":
      if (elapsed < RIDER_SETS_OFF) return { step: "cooking", progress: 0 };
      if (elapsed < RIDER_WAITS) return { step: "to_restaurant", progress: part(RIDER_SETS_OFF, RIDER_WAITS) };
      return { step: "collecting", progress: 0 };
    case "OUT_FOR_DELIVERY": return { step: "riding", progress: part(180, 300) };
    case "DELIVERED": return { step: "arrived", progress: 1 };
    case "CANCELLED": return null;
  }
}
