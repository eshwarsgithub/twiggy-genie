import type { UIMessage } from "ai";
import { sql } from "drizzle-orm";
import {
  bigserial, boolean, check, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid,
} from "drizzle-orm/pg-core";
import type { Diet } from "@/core/policy";
import type { OrderQuote } from "@/core/types";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").$type<"member" | "demo" | "eval">().notNull(),
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  name: text("name").notNull(),
  diet: text("diet").$type<Diet>().notNull(),
  allergens: text("allergens").array().notNull(),
  city: text("city").notNull(),
  address: text("address").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  defaultBudget: integer("default_budget"),
  createdAt: createdAt(),
}, (t) => [
  // The code checks these too. Here, the database itself refuses a value that the safety rules would not understand.
  check("users_diet_known", sql`${t.diet} in ('veg', 'jain', 'eggetarian', 'nonveg')`),
  check("users_kind_known", sql`${t.kind} in ('member', 'demo', 'eval')`),
  check("users_budget_positive", sql`${t.defaultBudget} > 0`),
]);

/** Only a SHA-256 hash is stored, so a leaked database cannot be used to log in. */
export const tokens = pgTable("tokens", {
  hash: text("hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"session" | "mcp">().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [
  index("tokens_user_idx").on(t.userId),
  check("tokens_kind_known", sql`${t.kind} in ('session', 'mcp')`),
]);

export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  cuisine: text("cuisine").notNull(),
  /** Untrusted: some descriptions contain prompt injections. Never sent to a model. */
  description: text("description").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  rating: doublePrecision("rating").notNull(),
  openHours: text("open_hours").notNull(),
  isOpen: boolean("is_open").notNull(),
  priceBand: integer("price_band").notNull(),
}, (t) => [index("restaurants_city_idx").on(t.city)]);

export const dishes = pgTable("dishes", {
  id: text("id").primaryKey(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  name: text("name").notNull(),
  vegType: text("veg_type").$type<"veg" | "egg" | "nonveg">().notNull(),
  jainFriendly: boolean("jain_friendly").notNull(),
  spiceLevel: integer("spice_level").notNull(),
  allergens: text("allergens").array().notNull(),
  price: integer("price").notNull(),
  prepMinutes: integer("prep_minutes").notNull(),
  rating: doublePrecision("rating").notNull(),
}, (t) => [
  index("dishes_restaurant_idx").on(t.restaurantId),
  check("dishes_veg_type_known", sql`${t.vegType} in ('veg', 'egg', 'nonveg')`),
  check("dishes_price_positive", sql`${t.price} > 0`),
]);

/** One cart per user. `version` goes up on every change, which voids older confirmations. */
export const carts = pgTable("carts", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  /** Allergens mentioned for this order only, on top of the profile. */
  extraAllergens: text("extra_allergens").array().notNull(),
  version: integer("version").notNull().default(0),
});

export const cartItems = pgTable("cart_items", {
  userId: uuid("user_id").notNull().references(() => carts.userId, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull().references(() => dishes.id),
  quantity: integer("quantity").notNull(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.dishId] }),
  check("cart_items_quantity_range", sql`${t.quantity} between 1 and 50`),
]);

export const confirmations = pgTable("confirmations", {
  id: text("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  fingerprint: text("fingerprint").notNull(),
  /** Reasons this order needs a second yes. Empty for ordinary orders. */
  extraReasons: text("extra_reasons").array().notNull(),
  /** Issued by the first place_order attempt when a second yes is needed. */
  extraConfirmationId: text("extra_confirmation_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("confirmations_user_idx").on(t.userId)]);

export const orders = pgTable("orders", {
  id: text("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** Unique, so the database itself refuses a second order from one confirmation. */
  confirmationId: text("confirmation_id").notNull().unique().references(() => confirmations.id),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  /** What the user agreed to, frozen at the time of ordering. */
  quote: jsonb("quote").$type<OrderQuote>().notNull(),
  total: integer("total").notNull(),
  placedAt: timestamp("placed_at", { withTimezone: true }).notNull(),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
}, (t) => [
  index("orders_user_idx").on(t.userId, t.placedAt),
  check("orders_total_positive", sql`${t.total} > 0`),
]);

/** Every tool call and its outcome. This feeds the decision replay and the attack lab. */
export const decisions = pgTable("decisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tool: text("tool").notNull(),
  /** "ok" or the code of the rule that refused the call. */
  outcome: text("outcome").notNull(),
  input: jsonb("input").notNull(),
  /** One factual line about the result, written by code. */
  summary: text("summary"),
  durationMs: integer("duration_ms").notNull(),
  createdAt: createdAt(),
}, (t) => [index("decisions_user_idx").on(t.userId, t.createdAt)]);

export const chats = pgTable("chats", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
}, (t) => [index("chats_user_idx").on(t.userId, t.createdAt)]);

export const chatMessages = pgTable("chat_messages", {
  position: bigserial("position", { mode: "number" }).primaryKey(),
  id: text("id").notNull().unique(),
  chatId: uuid("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  role: text("role").$type<"user" | "assistant">().notNull(),
  parts: jsonb("parts").$type<UIMessage["parts"]>().notNull(),
  createdAt: createdAt(),
}, (t) => [index("chat_messages_chat_idx").on(t.chatId, t.position)]);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetsAt: timestamp("resets_at", { withTimezone: true }).notNull(),
});
