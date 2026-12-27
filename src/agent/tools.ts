import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { dynamicTool, jsonSchema, type ToolSet } from "ai";
import type { Approval } from "./gate";

const ASK_BEFORE_CANCEL = { error: { code: "NOT_ASKED", message: "The user has not asked to cancel. Ask them first, and wait for their answer." } };

export type CallTool = (name: string, args?: Record<string, unknown>) => Promise<unknown>;

/** Connects to Twiggy's MCP server over HTTP, exactly as Claude or Cursor would. */
export async function connectMcp(url: string, token: string, customFetch?: typeof fetch) {
  const client = new Client({ name: "genie", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: customFetch,
  }));
  const { tools } = await client.listTools();
  const call: CallTool = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    if (result.structuredContent) return result.structuredContent;
    const text = (result.content as { type: string; text?: string }[]).find((c) => c.type === "text")?.text ?? "";
    try {
      return JSON.parse(text);
    } catch {
      return { error: { code: "INVALID_CALL", message: text } };
    }
  };
  return { tools, call, close: () => client.close() };
}
export type McpConnection = Awaited<ReturnType<typeof connectMcp>>;

/**
 * Gives the model the MCP tools. place_order is only there when the user has just approved an order,
 * takes no input from the model, and works once per turn. cancel_order works only if the user has asked to cancel.
 */
export function toolsForTurn(mcp: Pick<McpConnection, "tools" | "call">, approval: Approval | null, mayCancel = false): ToolSet {
  const set: ToolSet = {};
  for (const tool of mcp.tools) {
    if (tool.name === "place_order") continue;
    set[tool.name] = dynamicTool({
      description: tool.description,
      inputSchema: jsonSchema(tool.inputSchema as Parameters<typeof jsonSchema>[0]),
      execute: async (input) => (tool.name === "cancel_order" && !mayCancel ? ASK_BEFORE_CANCEL
        : mcp.call(tool.name, input as Record<string, unknown>)),
    });
  }
  if (approval) {
    let used = false;
    set.place_order = dynamicTool({
      description: "Place the order that the user has just approved.",
      inputSchema: jsonSchema({ type: "object", properties: {} }),
      execute: async () => {
        if (used) return { error: { code: "ONE_ATTEMPT", message: "Ask the user before trying again." } };
        used = true;
        const result = await mcp.call("place_order", {
          confirmation_id: approval.confirmationId,
          ...(approval.extraConfirmationId && { extra_confirmation_id: approval.extraConfirmationId }),
        });
        return { ...(result as object), confirmation_id: approval.confirmationId };
      },
    });
  }
  return set;
}
