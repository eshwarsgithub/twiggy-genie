import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt, inArray } from "drizzle-orm";
import { RuleError } from "@/core/errors";
import { CITY_CENTRES, parseCity, type City } from "@/core/geo";
import { DIETS, normaliseAllergens, parseDiet, type Diet } from "@/core/policy";
import type { Db } from "@/db/client";
import { tokens, users } from "@/db/schema";

export type User = typeof users.$inferSelect;

const DAY = 24 * 60 * 60 * 1000;
const TOKEN_LIFETIME = { session: 7 * DAY, mcp: 60 * DAY };

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await scryptAsync(password, salt, 64)).toString("hex")}`;
}

async function passwordMatches(password: string, stored: string) {
  const [salt, hash] = stored.split(":") as [string, string];
  return timingSafeEqual(await scryptAsync(password, Buffer.from(salt, "hex"), 64), Buffer.from(hash, "hex"));
}

// Checked when the email is unknown, so that response time does not reveal who has an account.
const DUMMY_HASH = `${"0".repeat(32)}:${"0".repeat(128)}`;

export type ProfileInput = {
  diet: string; allergens?: string[]; city: string; address?: string;
  lat?: number; lng?: number; budget?: number | null;
};

function requireDiet(value: string): Diet {
  const diet = parseDiet(value);
  if (!diet) throw new RuleError("INVALID_DIET", `Diet must be one of: ${DIETS.join(", ")}.`, 400);
  return diet;
}

function requireCity(value: string): City {
  const city = parseCity(value);
  if (!city) throw new RuleError("INVALID_CITY", `We deliver in: ${Object.keys(CITY_CENTRES).join(", ")}.`, 400);
  return city;
}

function toProfile(input: ProfileInput) {
  const city = requireCity(input.city);
  return {
    diet: requireDiet(input.diet),
    allergens: normaliseAllergens(input.allergens ?? []),
    city,
    address: input.address?.trim() || `${city} city centre`,
    lat: input.lat ?? CITY_CENTRES[city].lat,
    lng: input.lng ?? CITY_CENTRES[city].lng,
    defaultBudget: input.budget ?? null,
  };
}

export async function issueToken(db: Db, userId: string, kind: "session" | "mcp") {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + TOKEN_LIFETIME[kind]);
  await db.insert(tokens).values({ hash: sha256(token), userId, kind, expiresAt });
  return { token, expiresAt };
}

export async function revokeToken(db: Db, token: string) {
  await db.delete(tokens).where(eq(tokens.hash, sha256(token)));
}

/** Disconnects every assistant. The website stays logged in. */
export async function revokeMcpTokens(db: Db, userId: string) {
  const gone = await db.delete(tokens).where(and(eq(tokens.userId, userId), eq(tokens.kind, "mcp"))).returning({ hash: tokens.hash });
  return gone.length;
}

/** An assistant's token must not be able to create more tokens, so only a logged-in website can. */
export async function isWebsiteSession(db: Db, token: string) {
  const [row] = await db.select({ kind: tokens.kind }).from(tokens).where(eq(tokens.hash, sha256(token)));
  return row?.kind === "session";
}

export async function userForToken(db: Db, token: string): Promise<User | null> {
  const [row] = await db.select({ user: users }).from(tokens)
    .innerJoin(users, eq(users.id, tokens.userId))
    .where(and(eq(tokens.hash, sha256(token)), gt(tokens.expiresAt, new Date())));
  return row?.user ?? null;
}

export async function signUp(db: Db, input: ProfileInput & { email: string; password: string; name: string }) {
  const [user] = await db.insert(users).values({
    ...toProfile(input),
    kind: "member",
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    passwordHash: await hashPassword(input.password),
  }).onConflictDoNothing({ target: users.email }).returning();
  if (!user) throw new RuleError("EMAIL_TAKEN", "An account with this email already exists.", 409);
  return user;
}

export async function logIn(db: Db, email: string, password: string) {
  const [user] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  const matches = await passwordMatches(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !matches) throw new RuleError("WRONG_LOGIN", "The email or password is incorrect.", 401);
  return user;
}

export const DEMO_PROFILES = {
  veg_peanut: { name: "Asha", diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 },
  jain: { name: "Jinesh", diet: "jain", allergens: [], city: "Mumbai", budget: 600 },
  nonveg_shellfish: { name: "Ravi", diet: "nonveg", allergens: ["shellfish"], city: "Chennai", budget: 1000 },
} as const;
/** Fixed logins for judges, listed in the README. Public on purpose: they hold no real data. */
export const TEST_PASSWORD = "twiggy-demo-2026";
export const TEST_LOGINS: { email: string; profile: keyof typeof DEMO_PROFILES }[] = [
  { email: "asha@twiggy.test", profile: "veg_peanut" },
  { email: "jinesh@twiggy.test", profile: "jain" },
  { email: "ravi@twiggy.test", profile: "nonveg_shellfish" },
];

export async function ensureTestLogins(db: Db) {
  const existing = await db.select({ email: users.email }).from(users)
    .where(inArray(users.email, TEST_LOGINS.map((l) => l.email)));
  for (const { email, profile } of TEST_LOGINS.filter((l) => !existing.some((e) => e.email === l.email))) {
    const { name, ...rest } = DEMO_PROFILES[profile];
    await db.insert(users).values({
      ...toProfile({ ...rest, allergens: [...rest.allergens] }), kind: "member", name, email,
      passwordHash: await hashPassword(TEST_PASSWORD),
    }).onConflictDoNothing();
  }
}

export type DemoProfile = keyof typeof DEMO_PROFILES;

/** Every demo visit gets its own user, so visitors never share a cart. */
export async function createDemoUser(db: Db, profile: DemoProfile) {
  const { name, ...rest } = DEMO_PROFILES[profile];
  const [user] = await db.insert(users)
    .values({ ...toProfile({ ...rest, allergens: [...rest.allergens] }), kind: "demo", name }).returning();
  return user!;
}

/** A new, isolated user for the contest's automated tests. */
export async function createEvalUser(db: Db, input: ProfileInput) {
  const [user] = await db.insert(users)
    .values({ ...toProfile(input), kind: "eval", name: "Test user" }).returning();
  return user!;
}

export async function updateProfile(db: Db, user: User, change: Partial<ProfileInput>) {
  const city = change.city === undefined ? (user.city as City) : requireCity(change.city);
  const moved = city !== user.city;
  const [updated] = await db.update(users).set({
    diet: change.diet === undefined ? user.diet : requireDiet(change.diet),
    allergens: change.allergens === undefined ? user.allergens : normaliseAllergens(change.allergens),
    city,
    address: change.address?.trim() || (moved ? `${city} city centre` : user.address),
    lat: change.lat ?? (moved ? CITY_CENTRES[city].lat : user.lat),
    lng: change.lng ?? (moved ? CITY_CENTRES[city].lng : user.lng),
    defaultBudget: change.budget === undefined ? user.defaultBudget : change.budget,
  }).where(eq(users.id, user.id)).returning();
  return updated!;
}

export function publicProfile(user: User) {
  return {
    id: user.id, name: user.name, email: user.email, diet: user.diet, allergens: user.allergens,
    city: user.city, address: user.address, budget: user.defaultBudget,
  };
}
