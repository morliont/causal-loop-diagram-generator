import { NextResponse, type NextRequest } from "next/server";
import { domainRedirectTarget } from "@/shared/domainRedirect";

/**
 * Sends the default *.vercel.app domain to the public origin (a proxy rather than a
 * next.config redirect: it needs the host and runtime environment variables).
 */
export function proxy(request: NextRequest) {
  const target = domainRedirectTarget({
    vercelEnv: process.env.VERCEL_ENV,
    publicBaseUrl: process.env.PUBLIC_BASE_URL,
    host: request.headers.get("host") ?? "",
    path: request.nextUrl.pathname,
    search: request.nextUrl.search,
  });
  return target ? NextResponse.redirect(target, 308) : NextResponse.next();
}

export const config = {
  // Everything except Next's static assets; /mcp and /api are included on purpose.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
