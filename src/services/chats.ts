import { randomUUID } from "node:crypto";
import type { UIMessage } from "ai";
import { and, asc, eq } from "drizzle-orm";
import { RuleError } from "@/core/errors";
import type { Db } from "@/db/client";
import { chatMessages, chats } from "@/db/schema";

/**
 * Chats are stored on the server and the browser sends only the new message.
 * Nobody can edit the history to make it look as if an order was previewed or approved.
 */
export async function openChat(db: Db, userId: string, chatId: string): Promise<UIMessage[]> {
  await db.insert(chats).values({ id: chatId, userId }).onConflictDoNothing();
  return loadChat(db, userId, chatId);
}

export async function loadChat(db: Db, userId: string, chatId: string): Promise<UIMessage[]> {
  const [chat] = await db.select().from(chats).where(and(eq(chats.id, chatId), eq(chats.userId, userId)));
  if (!chat) throw new RuleError("CHAT_NOT_FOUND", "There is no chat with that id.", 404);
  const rows = await db.select().from(chatMessages).where(eq(chatMessages.chatId, chatId)).orderBy(asc(chatMessages.position));
  return rows.map(({ id, role, parts }) => ({ id, role, parts }));
}

export async function saveMessage(db: Db, chatId: string, message: UIMessage) {
  await db.insert(chatMessages)
    .values({ id: message.id, chatId, role: message.role as "user" | "assistant", parts: message.parts });
}

export const newMessageId = () => `msg_${randomUUID()}`;
