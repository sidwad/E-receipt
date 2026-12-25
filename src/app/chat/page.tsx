import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import { chatMessages } from "@/db/schema";
import { currentUser } from "@/lib/session";
import { ChatBox } from "./chat-box";

export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const user = await currentUser();
  const db = await getDb();
  const rows = await db.query.chatMessages.findMany({
    where: and(eq(chatMessages.userId, user.id), inArray(chatMessages.role, ["user", "assistant"])),
    orderBy: desc(chatMessages.createdAt),
    limit: 30,
  });
  const history = rows.reverse().map((r) => ({ role: r.role as "user" | "assistant", text: r.content, sms: r.channel === "sms" }));
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Assistant</h1>
      <ChatBox initial={history} enabled={Boolean(process.env.ANTHROPIC_API_KEY)} />
    </div>
  );
}
