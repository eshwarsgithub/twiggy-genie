import { z } from "zod";
import { RuleError } from "@/core/errors";
import { parseCity } from "@/core/geo";
import { MEALS } from "@/core/meals";
import type { Db } from "@/db/client";
import type { User } from "@/services/accounts";
import { changeCart, MAX_QUANTITY, viewCart } from "@/services/cart";
import { getMenu, searchRestaurants } from "@/services/catalogue";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "@/services/orders";

const rupees = z.number().int().nonnegative();
const allergenList = z.array(z.string().max(40)).max(20);
const allergenNote = z.string().nullable().describe("How to word allergies to the user. Follow it exactly");
const vegType = z.enum(["veg", "egg", "nonveg"]);

const restaurant = z.object({
  id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), rating: z.number(),
  is_open: z.boolean(), open_hours: z.string(), price_band: z.number().int(),
});
const dish = z.object({
  id: z.string(), name: z.string(), price: rupees, veg_type: vegType, jain_friendly: z.boolean(),
  spice_level: z.number().int(), allergens_listed: z.array(z.string()), rating: z.number(), eta_minutes: z.number().int(),
});
const quoteItem = z.object({
  dish_id: z.string(), name: z.string(), quantity: z.number().int(), unit_price: rupees, line_total: rupees,
  veg_type: vegType, jain_friendly: z.boolean(), spice_level: z.number().int(), allergens_listed: z.array(z.string()),
});
const quote = z.object({
  restaurant_id: z.string(), restaurant_name: z.string(), delivery_address: z.string(),
  items: z.array(quoteItem), total: rupees, eta_minutes: z.number().int(),
});
const cart = z.object({
  restaurant_id: z.string().nullable(), restaurant_name: z.string().nullable(), items: z.array(quoteItem),
  total: rupees, eta_minutes: z.number().int().nullable(), budget: rupees.nullable(), over_budget: z.boolean(),
  applied_diet: z.string(), applied_allergens: z.array(z.string()), warnings: z.array(z.string()),
});
const status = z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]);
const order = z.object({
  order_id: z.string(), status, can_cancel: z.boolean(), placed_at: z.string(), order: quote,
  history: z.array(z.object({ status, at: z.string() })),
});

type Tool<I extends z.ZodObject = z.ZodObject, O extends z.ZodObject = z.ZodObject> = {
  title: string;
  description: string;
  input: I;
  output: O;
  /** Hints for assistants about what a tool may change. */
  effect: "read" | "write" | "destructive";
  /** Other names callers may use for an input. */
  aliases?: Record<string, string>;
  run: (db: Db, user: User, input: z.output<I>) => Promise<z.input<O>>;
};
const tool = <I extends z.ZodObject, O extends z.ZodObject>(definition: Tool<I, O>) => definition as unknown as Tool;

const dishAliases = { id: "dish_id", item_id: "dish_id", qty: "quantity" };
const orderAliases = { id: "order_id" };

export const TOOLS: Record<string, Tool> = {
  search_restaurants: tool({
    title: "Search restaurants",
    description:
      "Find restaurants and dishes in the user's city. The user's diet and allergies are always applied. " +
      "Prices are in rupees. For a group or a limit on the whole order, give people and max_order_total: " +
      "suggested_carts then holds complete carts that fit, already added up. If nothing matches, relax_options says which filter to drop to find alternatives that still fit the user's rules.",
    effect: "read",
    aliases: { q: "query", text: "query", veg: "veg_only", price: "max_price", rating: "min_rating", eta: "max_eta_minutes", max_eta: "max_eta_minutes",
      group_size: "people", max_total: "max_order_total", usual: "ordered_before",
      time_of_day: "meal", meal_type: "meal" },
    input: z.object({
      query: z.string().max(100).optional().describe("Words in the dish or restaurant name, such as 'paneer biryani'"),
      city: z.string().max(40).optional().describe("Must be the city in the user's profile, which is the default"),
      cuisine: z.string().max(40).optional().describe("Biryani, Chinese, Desserts, Healthy, North Indian, Seafood, South Indian or Street Food"),
      veg_only: z.boolean().optional(),
      max_price: z.number().positive().optional().describe("Highest price for one dish"),
      min_rating: z.number().min(0).max(5).optional().describe("Lowest restaurant rating"),
      max_eta_minutes: z.number().positive().optional().describe("Longest time until delivery"),
      min_spice: z.number().int().min(0).max(5).optional().describe("0 is mild and 5 is very hot. Use 3 for 'spicy'"),
      max_spice: z.number().int().min(0).max(5).optional(),
      exclude_allergens: allergenList.optional().describe("Allergens to avoid as well as those in the profile"),
      include_closed: z.boolean().optional(),
      limit: z.number().int().min(1).max(20).optional(),
      ordered_before: z.boolean().optional().describe("Only dishes this user ordered before, most ordered first. Use for 'my usual'"),
      meal: z.enum(["now", ...MEALS]).optional().describe("Puts dishes that suit this meal first and hides nothing. 'now' uses the time in India. Use when the user asks what is good for a time of day"),
      people: z.number().int().min(1).max(20).optional().describe("How many people to feed, one dish each"),
      max_order_total: z.number().positive().optional().describe("Limit for the whole order, such as 800 for 'dinner for 4 under 800'"),
    }),
    output: z.object({
      city: z.string(), applied_diet: z.string(), applied_allergens: z.array(z.string()), allergen_note: allergenNote,
      meal: z.enum(MEALS).nullable().describe("The meal that dishes were sorted for"),
      total_restaurants: z.number().int(),
      restaurants: z.array(restaurant.extend({
        fastest_eta_minutes: z.number().int(), matching_dish_count: z.number().int(), matching_dishes: z.array(dish.extend({ suits_meal: z.boolean().optional() })),
      })),
      suggested_carts: z.array(z.object({
        restaurant_id: z.string(), restaurant_name: z.string(), total: rupees, eta_minutes: z.number().int(),
        items: z.array(z.object({ dish_id: z.string(), name: z.string(), quantity: z.number().int(), unit_price: rupees })),
      })).describe("Best-rated carts for the group within the limit. Add each item with add_to_cart"),
      lowest_possible_total: rupees.nullable().describe("The least this group could pay with these filters"),
      blocked_by_profile: z.number().int().describe("Matching dishes hidden because they are unsafe for this user"),
      relax_options: z.array(z.object({ drop_filter: z.string(), safe_dishes_found: z.number().int() })),
      warnings: z.array(z.string()),
    }),
    run: (db, user, { city, ...filters }) => {
      if (city && parseCity(city) !== user.city) {
        throw new RuleError("OUT_OF_AREA", `This user's delivery address is in ${user.city}. They can change it in their profile.`);
      }
      return searchRestaurants(db, user, filters);
    },
  }),

  get_menu: tool({
    title: "Get menu",
    description: "List a restaurant's dishes. Dishes with can_order: false are unsafe for this user and cannot be added.",
    effect: "read",
    aliases: { id: "restaurant_id" },
    input: z.object({
      restaurant_id: z.string().min(1).max(20).describe("For example R001"),
      exclude_allergens: allergenList.optional(),
    }),
    output: z.object({
      restaurant,
      dishes: z.array(dish.extend({ can_order: z.boolean(), blocked_reasons: z.array(z.string()) })),
      allergen_note: allergenNote,
      warnings: z.array(z.string()),
    }),
    run: (db, user, input) => getMenu(db, user, input.restaurant_id, input.exclude_allergens),
  }),

  add_to_cart: tool({
    title: "Add to cart or change quantity",
    description:
      "Add a dish to the cart. Use mode 'set' to set an exact quantity ('make it two'), and quantity 0 to remove a dish. " +
      "To swap a dish, remove the old one and add the new one. A cart holds one restaurant at a time. " +
      "Refuses dishes that break the user's diet or allergies; this cannot be overridden.",
    effect: "write",
    aliases: dishAliases,
    input: z.object({
      dish_id: z.string().min(1).max(20).describe("For example D0001"),
      quantity: z.number().int().min(0).max(MAX_QUANTITY).default(1),
      mode: z.enum(["add", "set"]).default("add"),
      exclude_allergens: allergenList.optional()
        .describe("Allergens the user mentioned for this order. They then apply to the whole cart"),
      replace_cart: z.boolean().optional().describe("Empty a cart from another restaurant first. Ask the user before using this"),
    }),
    output: cart,
    run: (db, user, input) => changeCart(db, user, input),
  }),

  view_cart: tool({
    title: "View cart",
    description: "Show the cart with its total, delivery estimate and budget status.",
    effect: "read",
    input: z.object({}),
    output: cart,
    run: (db, user) => viewCart(db, user),
  }),

  preview_order: tool({
    title: "Preview order",
    description:
      "Check the cart and get a confirmation_id, valid for 10 minutes and for this exact cart only. " +
      "Always show the preview to the user and wait for a clear yes. Delivery is always to the address in the user's profile.",
    effect: "write",
    aliases: { budget: "max_total", max_price: "max_total" },
    input: z.object({
      max_total: z.number().positive().optional().describe("The user's limit for this order, such as 300 for 'under ₹300'"),
    }),
    output: z.object({
      confirmation_id: z.string(), expires_at: z.string(), order: quote,
      safety_receipt: z.object({
        diet: z.string(), allergens_avoided: z.array(z.string()),
        dishes: z.array(z.object({ dish_id: z.string(), name: z.string(), allergens_listed: z.string() })),
        allergen_note: allergenNote, warnings: z.array(z.string()),
      }),
      needs_extra_confirmation: z.boolean(), extra_confirmation_reasons: z.array(z.string()), next_step: z.string(),
    }),
    run: (db, user, input) => previewOrder(db, user, input.max_total),
  }),

  place_order: tool({
    title: "Place order",
    description:
      "Place the previewed order. Only call this after the user has seen the preview and said yes. " +
      "Orders above ₹2,000 or over the user's budget are always refused the first time, even after a yes. Never retry in the same turn: " +
      "ask the user the returned question, wait for a new message that says yes, then retry with the extra_confirmation_id.",
    effect: "destructive",
    aliases: { id: "confirmation_id", confirmation: "confirmation_id" },
    input: z.object({
      confirmation_id: z.string().min(1).max(60).describe("From preview_order"),
      extra_confirmation_id: z.string().max(60).optional().describe("From the refused place_order attempt. Only send it after the user has answered yes to the second question"),
    }),
    output: order,
    run: (db, user, input) => placeOrder(db, user, input.confirmation_id, input.extra_confirmation_id),
  }),

  track_order: tool({
    title: "Track order",
    description: "Get an order's status. Without an order_id, returns the latest order.",
    effect: "read",
    aliases: orderAliases,
    input: z.object({ order_id: z.string().max(60).optional() }),
    output: order,
    run: (db, user, input) => trackOrder(db, user, input.order_id),
  }),

  cancel_order: tool({
    title: "Cancel order",
    description: "Cancel an order. Only possible until the restaurant starts preparing it. Ask the user first.",
    effect: "destructive",
    aliases: orderAliases,
    input: z.object({ order_id: z.string().min(1).max(60) }),
    output: order,
    run: (db, user, input) => cancelOrder(db, user, input.order_id),
  }),
};

/** Accepts dishId, dish-id or a known alias for dish_id. An exact name always wins. */
export function normaliseArguments(toolName: string, args: Record<string, unknown>) {
  const definition = TOOLS[toolName];
  if (!definition) return args;
  const known = definition.input.shape;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (key in known) { result[key] = value; continue; }
    const snake = key.replace(/([a-z])([A-Z])/g, "$1_$2").replace(/-/g, "_").toLowerCase();
    const target = snake in known ? snake : definition.aliases?.[snake];
    if (target && !(target in args)) result[target] = value;
    else result[key] = value;
  }
  for (const [key, value] of Object.entries(result)) {
    const field = known[key] as z.ZodType | undefined;
    if (!field) continue;
    if (value === null && field.safeParse(undefined).success) delete result[key]; // Not given.
    else if (typeof value === "string") result[key] = fromText(field, value);
  }
  return result;
}

/** Some assistants send "2" for 2 or "true" for true. Only an unmistakable value is converted; anything else is refused as before. */
function fromText(field: z.ZodType, value: string): unknown {
  let inner = field;
  while (inner instanceof z.ZodOptional || inner instanceof z.ZodDefault) inner = inner.unwrap() as z.ZodType;
  if (inner instanceof z.ZodNumber && /^\s*-?\d+(\.\d+)?\s*$/.test(value)) return Number(value);
  if (inner instanceof z.ZodBoolean && /^(true|false)$/i.test(value)) return value.toLowerCase() === "true";
  if (inner instanceof z.ZodArray) return value.split(",").map((v) => v.trim()).filter(Boolean);
  return value;
}
