import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { DELETE, GET, POST } from "@/app/mcp/route";
import { POST as evalToken } from "@/app/api/eval/token/route";

export type RawDish = {
  id: string; restaurant_id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; prep_minutes: number;
};
export type RawRestaurant = { id: string; name: string; city: string; cuisine: string; description: string; is_open: boolean };
const read = (file: string) => JSON.parse(readFileSync(`data/${file}.json`, "utf8"));
export const rawDishes: RawDish[] = read("dishes");
export const rawRestaurants: RawRestaurant[] = read("restaurants");
export const restaurantOf = (d: RawDish) => rawRestaurants.find((r) => r.id === d.restaurant_id)!;

/** First dish in an open restaurant of this city that matches. */
export function pick(city: string, test: (d: RawDish) => boolean) {
  const found = rawDishes.find((d) => restaurantOf(d).city === city && restaurantOf(d).is_open && test(d));
  if (!found) throw new Error("No such dish in the dataset");
  return found;
}

export async function newToken(profile: Record<string, unknown>) {
  const response = await evalToken(new Request("http://twiggy.test/api/eval/token", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile),
  }));
  return { status: response.status, body: (await response.json()) as { token: string } };
}

const routes: Record<string, (r: Request) => Response | Promise<Response>> = { POST, GET, DELETE };

/** A real MCP client talking to our real /mcp route, without needing a running web server. */
export async function connect(profile: Record<string, unknown>) {
  const { body } = await newToken(profile);
  const client = new Client({ name: "tests", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://twiggy.test/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${body.token}` } },
    fetch: async (url, init) => routes[init?.method ?? "GET"]!(new Request(url, init)),
  }));
  await client.listTools(); // Makes the client check every result against our output schemas.

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0]!.text;
    let data: any;
    try { data = JSON.parse(text); } catch { data = { error: { code: "PROTOCOL", message: text } }; }
    return { ok: !result.isError, data, code: data.error?.code as string | undefined, text };
  };
  return { client, call, token: body.token };
}
