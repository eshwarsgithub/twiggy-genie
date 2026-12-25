import type { UIMessage } from "ai";
import { expect, it } from "vitest";
import { spokenReply } from "@/components/speech";

const tool = (toolName: string, output: object) =>
  ({ type: "dynamic-tool", toolName, toolCallId: toolName, state: "output-available", input: {}, output });
const reply = (text: string, ...tools: object[]) =>
  ({ id: "1", role: "assistant", parts: [...tools, { type: "text", text }] }) as UIMessage;
const order = { restaurant_name: "Royal Darbar", total: 1485, items: [{ name: "Pav Bhaji", quantity: 3 }] };

it("says the server's result, even when the model claims something else", () => {
  const refused = tool("place_order", { error: { message: "The total is above ₹2,000. Ask the user again.", extra_confirmation_id: "x" } });
  expect(spokenReply(reply("Done! Your order is placed.", refused)))
    .toBe("Not ordered yet. The total is above 2000 rupees. Should I order it anyway?");
  expect(spokenReply(reply("Done!", tool("place_order", { order_id: "ord_1", order }))))
    .toBe("Order placed. 3 Pav Bhaji from Royal Darbar, 1485 rupees.");
});

it("adds the checked total to a preview and drops symbols", () => {
  expect(spokenReply(reply("**Pav Bhaji** it is 😋 Shall I place it?", tool("preview_order", { order }))))
    .toBe("The total is 1485 rupees. Pav Bhaji it is Shall I place it?");
});
