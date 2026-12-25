import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { receipts } from "@/db/schema";
import { currentUser } from "@/lib/session";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const user = await currentUser();
  const db = await getDb();
  const r = await db.query.receipts.findFirst({ where: and(eq(receipts.id, id), eq(receipts.userId, user.id)) });
  if (!r?.fileKey) return new Response("Not found", { status: 404 });
  const data = await getStorage().get(r.fileKey);
  if (!data) return new Response("Not found", { status: 404 });
  const type = r.mimeType && /^(image\/(jpeg|png|gif|webp|heic)|application\/pdf)$/.test(r.mimeType) ? r.mimeType : "application/octet-stream";
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
