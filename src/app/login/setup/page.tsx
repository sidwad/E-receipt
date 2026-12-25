import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { pendingSecret } from "@/lib/auth/service";
import { totpUri } from "@/lib/auth/totp";
import { readSession } from "@/lib/session";
import { SetupForm } from "./setup-form";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const current = await readSession();
  // Confirming the code finishes sign-in and refreshes this page while the recovery
  // codes are still on screen, so a finished session renders the form instead of redirecting.
  if (current?.session.stage === "full") return <SetupForm enrollment={null} />;
  const secret = current && pendingSecret(current.session);
  if (!secret) redirect("/login");
  const qr = await QRCode.toDataURL(totpUri(secret, current.user.email), { width: 400, margin: 2 });
  return <SetupForm enrollment={{ qr, secret }} />;
}
