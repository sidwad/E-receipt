export const dynamic = "force-dynamic";

/** Unauthenticated liveness check for the host's health checks. */
export function GET() {
  return Response.json({ ok: true });
}
