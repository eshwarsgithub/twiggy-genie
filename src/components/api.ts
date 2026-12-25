export type User = { id: string; name: string; diet: string; allergens: string[]; city: string; address: string; budget: number | null };
type Item = { dish_id: string; name: string; quantity: number; line_total: number };
export type Cart = {
  restaurant_name: string | null; items: Item[]; total: number; eta_minutes: number | null;
  budget: number | null; over_budget: boolean; warnings: string[];
};
export type Preview = {
  confirmation_id: string;
  order: { restaurant_name: string; delivery_address: string; items: Item[]; total: number; eta_minutes: number };
  safety_receipt: { diet: string; allergens_avoided: string[]; dishes: { dish_id: string; name: string; allergens_listed: string }[]; warnings: string[] };
  needs_extra_confirmation: boolean; extra_confirmation_reasons: string[];
};
export type Order = { order_id: string; status: string; can_cancel: boolean; order: Preview["order"] };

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

export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
