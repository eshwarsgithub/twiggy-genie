import { beforeAll, expect, it } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { GET as getCart, POST as postCart } from "@/app/api/cart/route";
import { GET as getMe, PATCH as patchMe } from "@/app/api/me/route";
import { POST as placeOrder } from "@/app/api/orders/route";
import { POST as preview } from "@/app/api/orders/preview/route";
import { GET as search } from "@/app/api/restaurants/route";
import { openEmbeddedDb, setDb, type Db } from "@/db/client";
import { tokens, users } from "@/db/schema";

let db: Db;
beforeAll(async () => { db = await openEmbeddedDb(); setDb(db); });

const context = { params: Promise.resolve({}) };
const request = (path: string, body?: unknown, cookie = "", method = body ? "POST" : "GET") =>
  new Request(`http://twiggy.test${path}`, {
    method, headers: { "Content-Type": "application/json", cookie }, body: body ? JSON.stringify(body) : undefined,
  });
const cookieOf = (r: Response) => r.headers.get("set-cookie")!.split(";")[0]!;
const asha = { email: "Asha@Example.com", password: "correct horse", name: "Asha", diet: "veg", allergens: ["milk"], city: "Bangalore", budget: 400 };

it("signs up, orders and logs out", async () => {
  const created = await signup(request("/api/auth/signup", asha));
  expect(created.status).toBe(201);
  expect(created.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Lax/);
  const cookie = cookieOf(created);
  expect((await (await getMe(request("/api/me", undefined, cookie), context)).json()).user)
    .toMatchObject({ email: "asha@example.com", diet: "veg", allergens: ["dairy"], city: "Bengaluru", budget: 400 });

  const found = await (await search(request("/api/restaurants?query=dosa&max_price=400", undefined, cookie), context)).json();
  const dish = found.restaurants[0].matching_dishes[0];
  expect((await postCart(request("/api/cart", { dish_id: dish.id }, cookie), context)).status).toBe(200);
  const { confirmation_id } = await (await preview(request("/api/orders/preview", {}, cookie), context)).json();
  expect((await placeOrder(request("/api/orders", { confirmation_id }, cookie), context)).status).toBe(201);

  await logout(request("/api/auth/logout", {}, cookie));
  expect((await getCart(request("/api/cart", undefined, cookie), context)).status).toBe(401);
});

it("protects accounts", async () => {
  expect((await signup(request("/api/auth/signup", asha))).status).toBe(409);
  expect((await signup(request("/api/auth/signup", { ...asha, email: "b@example.com", password: "short" }))).status).toBe(400);
  expect((await login(request("/api/auth/login", { email: asha.email, password: "wrong" }))).status).toBe(401);
  expect((await login(request("/api/auth/login", { email: "nobody@example.com", password: "wrong" }))).status).toBe(401);
  const good = await login(request("/api/auth/login", { email: "asha@example.com", password: asha.password }));
  expect(good.status).toBe(200);

  const changed = await patchMe(request("/api/me", { diet: "jain", city: "Pune" }, cookieOf(good), "PATCH"), context);
  expect((await changed.json()).user).toMatchObject({ diet: "jain", city: "Pune", address: "Pune city centre", budget: 400 });

  // Neither the password nor a usable token may be stored.
  const stored = JSON.stringify([await db.select().from(users), await db.select().from(tokens)]);
  expect(stored).not.toContain(asha.password);
  expect(stored).not.toContain(cookieOf(good).split("=")[1]);
});

it("slows down password guessing", async () => {
  const guess = () => login(request("/api/auth/login", { email: "victim@example.com", password: "guess" }));
  for (let i = 0; i < 10; i++) expect((await guess()).status).toBe(401);
  expect((await guess()).status).toBe(429);
});
