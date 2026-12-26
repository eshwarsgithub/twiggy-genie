/** What people in India usually eat at each time of day. Used to sort dishes, never to hide them. */
export const MEALS = ["breakfast", "lunch", "snack", "dinner", "late_night"] as const;
export type Meal = (typeof MEALS)[number];

const SUITS: Record<Meal, RegExp> = {
  breakfast: /idli|dosa|medu vada|upma|paratha|chole bhature|sprouts/i,
  lunch: /thali|biryani|rice|khichdi|dal makhani|chole bhature|salad|bowl|curry/i,
  snack: /chaat|bhel|pani puri|dabeli|vada|pav bhaji|kathi roll|chikki|manchurian/i,
  dinner: /biryani|thali|butter|kadai|dal makhani|rogan josh|curry|masala$|chettinad|noodles|khichdi|dosa|paratha/i,
  late_night: /noodles|kathi roll|fried rice|pav bhaji|khichdi|idli|brownie|gulab jamun/i,
};

/** The hour in India, wherever the server or browser is. India has one time zone and no summer time. */
const indianHour = (now: Date) => new Date(now.getTime() + 5.5 * 3_600_000).getUTCHours();

export function mealAt(now: Date): Meal {
  const hour = indianHour(now);
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 19) return "snack";
  if (hour >= 19 && hour < 23) return "dinner";
  return "late_night";
}

/** Dish names can end in a size, such as "Crab Masala (Large)". */
export const suitsMeal = (meal: Meal, dishName: string) => SUITS[meal].test(dishName.replace(/ \((?:Regular|Large|Combo|Special)\)$/, ""));

export const mealName = (meal: Meal) => ({ snack: "an evening snack", late_night: "a late-night bite" } as Record<string, string>)[meal] ?? meal;
