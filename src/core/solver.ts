/**
 * Finds the best-rated set of dishes for a group within a spending limit. Exact, not a guess.
 * Adding up prices under a limit is something language models get wrong, so code does it.
 */
export type SolverDish = { id: string; price: number; rating: number };
export type Pick = { id: string; quantity: number };

/** Taken off for each repeat of a dish, so that a slightly lower-rated second dish wins over a duplicate. */
export const REPEAT_PENALTY = 5;

type State = { cost: number; from: State | null; id: string; quantity: number };

/**
 * One dish per person. cheapest[k][s] is the lowest cost of k dishes that score s in total.
 * Ratings have one decimal, so scores are small whole numbers and every possible score is covered.
 */
export function solveCart(dishes: SolverDish[], people: number, maxTotal = Infinity) {
  const points = (d: SolverDish, copies: number) => copies * Math.round(d.rating * 10) - (copies - 1) * REPEAT_PENALTY;
  const cheapest: Map<number, State>[] = Array.from({ length: people + 1 }, () => new Map());
  cheapest[0]!.set(0, { cost: 0, from: null, id: "", quantity: 0 });

  for (const dish of dishes) {
    // Counting down keeps each dish to one decision about its number of copies.
    for (let k = people; k >= 1; k -= 1) {
      for (let copies = 1; copies <= k; copies += 1) {
        for (const [score, from] of cheapest[k - copies]!) {
          const cost = from.cost + copies * dish.price;
          const total = score + points(dish, copies);
          if (cost <= maxTotal && cost < (cheapest[k]!.get(total)?.cost ?? Infinity)) {
            cheapest[k]!.set(total, { cost, from, id: dish.id, quantity: copies });
          }
        }
      }
    }
  }

  const finished = cheapest[people]!;
  if (finished.size === 0) return null;
  const score = Math.max(...finished.keys());
  const best = finished.get(score)!;
  const picks: Pick[] = [];
  for (let s: State | null = best; s && s.quantity > 0; s = s.from) picks.push({ id: s.id, quantity: s.quantity });
  return { picks: picks.reverse(), total: best.cost, score };
}
