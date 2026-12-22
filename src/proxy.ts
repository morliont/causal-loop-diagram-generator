import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy } from "@/shared/contentSecurityPolicy";
import { domainRedirectTarget } from "@/shared/domainRedirect";

/**
 * Runs before every request. Two jobs:
 *
 * 1. Sends the default *.vercel.app domain to the public origin (a proxy rather than a
 *    next.config redirect: it needs the host and runtime environment variables).
 * 2. Gives each production response its own content-security-policy with a fresh nonce,
 *    so Next can mark its inline scripts instead of allowing all of them (see
 *    src/shared/contentSecurityPolicy.ts). Next reads the policy from the request headers
 *    to do so; development is left out, since the dev server needs eval.
 */
export function proxy(request: NextRequest) {
  const target = domainRedirectTarget({
    vercelEnv: process.env.VERCEL_ENV,
    publicBaseUrl: process.env.PUBLIC_BASE_URL,
    host: request.headers.get("host") ?? "",
    path: request.nextUrl.pathname,
    search: request.nextUrl.search,
  });
  if (target) return NextResponse.redirect(target, 308);

  if (process.env.NODE_ENV !== "production") return NextResponse.next();

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", policy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  // Everything except Next's static assets; /mcp and /api are included on purpose.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
