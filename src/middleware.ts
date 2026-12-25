import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "./lib/session-cookie";

/**
 * Sends visitors without a session cookie to the sign-in page. The cookie itself
 * is checked by currentUser() in src/lib/session.ts, which has database access.
 * Webhook routes (/api/inbound/*) verify their own signatures; /api/health and /privacy are public.
 * In production the app refuses to serve pages until sign-in is configured.
 */
export function middleware(req: NextRequest) {
  if (!process.env.APP_PASSWORD) {
    if (process.env.NODE_ENV === "production") return new NextResponse("APP_PASSWORD is not set", { status: 503 });
    return NextResponse.next();
  }
  if ((process.env.AUTH_SECRET ?? "").length < 32) {
    return new NextResponse("AUTH_SECRET must be set to at least 32 characters", { status: 503 });
  }
  const { pathname } = req.nextUrl;
  if (pathname === "/login" || pathname.startsWith("/login/") || req.cookies.has(SESSION_COOKIE)) {
    return NextResponse.next();
  }
  return NextResponse.redirect(new URL("/login", req.url), 303);
}

export const config = {
  matcher: ["/((?!api/inbound|api/health|privacy$|_next/static|_next/image|favicon.ico|manifest.webmanifest).*)"],
};
