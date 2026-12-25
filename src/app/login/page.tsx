import { redirect } from "next/navigation";
import { readSession, signInDisabled } from "@/lib/session";
import { PasswordForm } from "./password-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (signInDisabled() || (await readSession())?.session.stage === "full") redirect("/");
  return <PasswordForm />;
}
