import { expect, it } from "vitest";
import { orderProgress, sceneAt } from "@/core/lifecycle";

it("draws each stage of a delivery in order, and nothing for a cancelled order", () => {
  const placed = new Date(0);
  const step = (s: number) => sceneAt(orderProgress(placed, null, new Date(s * 1000)).status, s)!.step;
  expect([0, 30, 100, 140, 170, 200, 301].map(step)).toEqual(["sent", "kitchen", "cooking", "to_restaurant", "collecting", "riding", "arrived"]);
  expect(sceneAt("OUT_FOR_DELIVERY", 240)!.progress).toBe(0.5);
  expect(sceneAt("OUT_FOR_DELIVERY", 10)!.progress).toBe(0); // A wrong clock on the device cannot move the rider backwards.
  expect(sceneAt("CANCELLED", 30)).toBeNull();
});
