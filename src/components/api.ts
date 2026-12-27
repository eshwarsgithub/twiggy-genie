export type User = { id: string; name: string; diet: string; allergens: string[]; city: string; address: string; budget: number | null };
export type Item = { dish_id: string; name: string; quantity: number; line_total: number; allergens_listed: string[] };
export type Cart = {
  restaurant_id: string | null; restaurant_name: string | null; items: Item[]; total: number; eta_minutes: number | null;
  budget: number | null; over_budget: boolean; warnings: string[];
};
type Quote = { restaurant_name: string; delivery_address: string; items: Item[]; total: number; eta_minutes: number };
export type Preview = {
  confirmation_id: string;
  order: Quote;
  safety_receipt: { diet: string; allergens_avoided: string[]; dishes: { dish_id: string; name: string; allergens_listed: string }[]; warnings: string[] };
  needs_extra_confirmation: boolean; extra_confirmation_reasons: string[];
};
export type Order = {
  order_id: string; status: string; can_cancel: boolean; placed_at: string; order: Quote;
  history: { status: string; at: string }[];
};
export type Dish = {
  id: string; name: string; price: number; veg_type: "veg" | "egg" | "nonveg"; spice_level: number;
  allergens_listed: string[]; rating: number; eta_minutes: number;
};
export type Restaurant = {
  id: string; name: string; cuisine: string; rating: number; is_open: boolean; open_hours: string; price_band: number;
};
export type Found = Restaurant & { fastest_eta_minutes: number; matching_dish_count: number; matching_dishes: Dish[] };
export type SuggestedCart = {
  restaurant_id: string; restaurant_name: string; total: number; eta_minutes: number;
  items: { dish_id: string; name: string; quantity: number; unit_price: number }[];
};
export type SearchResult = { total_restaurants: number; restaurants: Found[]; suggested_carts?: SuggestedCart[] };
export type Menu = {
  restaurant: Restaurant; dishes: (Dish & { can_order: boolean; blocked_reasons: string[] })[]; warnings: string[];
};

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(data?.error?.message ?? "Something went wrong.", response.status);
  return data as T;
}

/** A refusal without the words that are meant for an assistant, such as "Call preview_order again". */
export const forPeople = (message: string) => message.split(/ (?:Ask the user|Call preview_order)/)[0]!;

export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
export const plain = (word: string) => word.replaceAll("_", " ");
export const DIET_NAMES: Record<string, string> = { veg: "Veg", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-veg" };
export const dietName = (diet: string) => DIET_NAMES[diet] ?? diet;
export const itemCount = (items: Item[]) => items.reduce((sum, i) => sum + i.quantity, 0);
export const itemList = (items: Item[]) => items.map((i) => `${i.quantity} × ${i.name}`).join(", ");
