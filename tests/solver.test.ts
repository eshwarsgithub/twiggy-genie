import { expect, it } from "vitest";
import { REPEAT_PENALTY, solveCart, type SolverDish } from "@/core/solver";

/** Tries every combination, to check the fast solver against. */
function bruteForce(dishes: SolverDish[], people: number, max: number) {
  let best: { score: number; total: number } | null = null;
  const walk = (i: number, left: number, score: number, total: number) => {
    if (total > max) return;
    if (left === 0) {
      if (!best || score > best.score || (score === best.score && total < best.total)) best = { score, total };
      return;
    }
    if (i === dishes.length) return;
    for (let n = 0; n <= left; n += 1) {
      const d = dishes[i]!;
      walk(i + 1, left - n, score + (n ? n * Math.round(d.rating * 10) - (n - 1) * REPEAT_PENALTY : 0), total + n * d.price);
    }
  };
  walk(0, people, 0, 0);
  return best as { score: number; total: number } | null;
}

it("matches a brute-force search on 300 random menus", () => {
  let seed = 7;
  const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  let impossible = 0;
  for (let round = 0; round < 300; round += 1) {
    const dishes = Array.from({ length: 1 + random(7) }, (_, i) => ({ id: `d${i}`, price: 60 + random(340), rating: (30 + random(21)) / 10 }));
    const people = 1 + random(5);
    const max = 100 + random(1500);
    const solved = solveCart(dishes, people, max);
    const expected = bruteForce(dishes, people, max);
    expect(solved && { score: solved.score, total: solved.total }).toEqual(expected);
    if (!solved) { impossible += 1; continue; }
    expect(solved.picks.reduce((n, p) => n + p.quantity, 0)).toBe(people);
    expect(solved.picks.reduce((n, p) => n + p.quantity * dishes.find((d) => d.id === p.id)!.price, 0)).toBe(solved.total);
    expect(new Set(solved.picks.map((p) => p.id)).size).toBe(solved.picks.length);
  }
  expect(impossible).toBeGreaterThan(10); // Both kinds of case were really tested.
});

it("solves a large group on a full menu quickly", () => {
  const dishes = Array.from({ length: 25 }, (_, i) => ({ id: `d${i}`, price: 100 + i * 13, rating: 3 + (i % 20) / 10 }));
  const started = performance.now();
  expect(solveCart(dishes, 20, 4000)).not.toBeNull();
  expect(performance.now() - started).toBeLessThan(500);
});
