export type QuoteItem = {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens_listed: string[];
};

/** The full description of an order: what, from where, to where, and for how much. */
export type OrderQuote = {
  restaurant_id: string;
  restaurant_name: string;
  delivery_address: string;
  items: QuoteItem[];
  total: number;
  eta_minutes: number;
};
