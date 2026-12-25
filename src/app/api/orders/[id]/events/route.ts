import { setTimeout as sleep } from "node:timers/promises";
import { userRoute } from "@/http/api";
import { trackOrder } from "@/services/orders";

export const maxDuration = 60;
const POLL_MS = 2000;
/** Below the hosting limit. The browser reconnects by itself and carries on. */
const CONNECTION_MS = 50_000;
const FINAL = ["DELIVERED", "CANCELLED"];

/** Live order status as server-sent events. Sends an event only when the status changes. */
export const GET = userRoute(async (request, db, user, params) => {
  const first = await trackOrder(db, user, params.id!); // Fails with a normal 404 before streaming starts.
  const encoder = new TextEncoder();
  let open = true;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      const started = Date.now();
      let order = first;
      try {
        send(`retry: 1000\nevent: order\ndata: ${JSON.stringify(order)}\n\n`);
        while (open && !request.signal.aborted && !FINAL.includes(order.status) && Date.now() - started < CONNECTION_MS) {
          await sleep(POLL_MS, undefined, { signal: request.signal });
          const latest = await trackOrder(db, user, order.order_id);
          if (latest.status !== order.status) send(`event: order\ndata: ${JSON.stringify(latest)}\n\n`);
          order = latest;
        }
      } catch (error) {
        if (open && !request.signal.aborted) console.error("Live tracking failed", error);
      }
      if (open) controller.close();
    },
    cancel() { open = false; },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
});
