import { consumeStream, createUIMessageStreamResponse, toUIMessageStream, type UIMessage } from "ai";
import { after } from "next/server";
import { z } from "zod";
import { needsModel, runGenie } from "@/agent/genie";
import { genieModel } from "@/agent/model";
import { connectMcp } from "@/agent/tools";
import { bearerToken, clientIp, readBody, sessionToken, userRoute } from "@/http/api";
import { chatBody } from "@/http/schemas";
import { publicProfile } from "@/services/accounts";
import { loadChat, newMessageId, openChat, saveMessage } from "@/services/chats";
import { limitRate, withinLimit } from "@/services/limits";

export const maxDuration = 60;
const DAY = 24 * 60;
/** Messages a day that may use a paid model, per address and for everyone. About $0.20 a day at most. */
const PAID_PER_ADDRESS = 60;
const PAID_FOR_EVERYONE = 150;

/** Our own address. In production it never comes from the request, so a token cannot be sent elsewhere. */
function mcpUrl(request: Request) {
  const host = process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return new URL("/mcp", host ? `https://${host}` : request.url).href;
}

export const GET = userRoute(async (request, db, user) => {
  const id = z.uuid().parse(new URL(request.url).searchParams.get("id"));
  return { messages: await loadChat(db, user.id, id) };
});

export const POST = userRoute(async (request, db, user) => {
  const { id, text } = await readBody(request, chatBody);
  // Anyone can open a demo account, so these keep one visitor from using up Genie for everyone.
  await Promise.all([
    limitRate(db, `chat:${user.id}`, 40, 10),
    limitRate(db, `chat:${clientIp(request)}`, 150, DAY),
  ]);
  await limitRate(db, "chat:everyone", 400, DAY); // Last, so that someone who is already blocked does not use it up.
  const history = await openChat(db, user.id, id);
  // After the day's paid messages, Genie goes on with the free model. A plain yes uses no AI, so it does not count.
  const paid = !needsModel(history, text)
    || (await withinLimit(db, `ai:${clientIp(request)}`, PAID_PER_ADDRESS, DAY) && await withinLimit(db, "ai:everyone", PAID_FOR_EVERYONE, DAY));
  const model = genieModel({ freeOnly: !paid });
  const message: UIMessage = { id: newMessageId(), role: "user", parts: [{ type: "text", text }] };

  const mcp = await connectMcp(mcpUrl(request), (bearerToken(request) ?? sessionToken(request))!);
  const result = await runGenie({ model, mcp, profile: publicProfile(user), history, message, userText: text });
  await saveMessage(db, id, message);

  return createUIMessageStreamResponse({
    // Reads a second copy of the reply, so it is finished and saved even if the browser disconnects.
    consumeSseStream: ({ stream }) => after(consumeStream({ stream })),
    stream: toUIMessageStream({
      stream: result.stream,
      sendReasoning: false,
      generateMessageId: newMessageId,
      onError: (error) => {
        console.error("Genie failed", error);
        return "Genie could not answer just now. Please try again in a moment.";
      },
      onEnd: async ({ responseMessage }) => {
        if (responseMessage.parts.length > 0) await saveMessage(db, id, responseMessage);
        await mcp.close();
      },
    }),
  });
});
