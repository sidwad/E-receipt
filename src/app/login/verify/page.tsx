import { redirect } from "next/navigation";
import { readSession } from "@/lib/session";
import { VerifyForm } from "./verify-form";

export const dynamic = "force-dynamic";

export default async function VerifyPage() {
  if ((await readSession())?.session.stage !== "verify") redirect("/login");
  return <VerifyForm />;
}
