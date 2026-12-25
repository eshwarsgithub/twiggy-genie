/** One line per tool result for the decision replay. Built from the data, never by a model. */
type Data = Record<string, any>;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const SUMMARIES: Record<string, (r: Data) => string> = {
  search_restaurants: (r) => {
    const parts = [`Found ${plural(r.total_restaurants, "restaurant")}`];
    if (r.blocked_by_profile > 0) parts.push(`hid ${plural(r.blocked_by_profile, "matching dish").replace("dishs", "dishes")} that broke the user's rules`);
    if (r.suggested_carts.length > 0) parts.push(`worked out ${plural(r.suggested_carts.length, "complete cart")}`);
    return `${parts.join(", ")}.`;
  },
  get_menu: (r) => `${r.restaurant.name}: ${r.dishes.filter((d: Data) => d.can_order).length} of ${r.dishes.length} dishes are allowed for this user.`,
  add_to_cart: (r) => `Cart total is ₹${r.total}.`,
  view_cart: (r) => `Cart total is ₹${r.total}.`,
  preview_order: (r) => `Passed every check. Total ₹${r.order.total}${r.needs_extra_confirmation ? ", needs a second yes" : ""}.`,
  place_order: (r) => `Passed every check again. Order placed for ₹${r.order.total}.`,
  track_order: (r) => `Status: ${r.status}.`,
  cancel_order: () => "Order cancelled.",
};

export const summarise = (tool: string, result: Data) => SUMMARIES[tool]?.(result) ?? "Done.";
