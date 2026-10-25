/**
 * Where a request on the default `*.vercel.app` domain should go instead (spec §12): the
 * public origin, same path and query. Null means "serve it here". Pure, so the proxy stays
 * a thin wrapper and the rules are testable.
 */
export function domainRedirectTarget(input: {
  vercelEnv: string | undefined;
  publicBaseUrl: string | undefined;
  host: string;
  path: string;
  search?: string;
}): string | null {
  // Preview and development deployments live on .vercel.app on purpose.
  if (input.vercelEnv !== "production") return null;
  if (!input.publicBaseUrl) return null;
  const hostname = (host: string) => host.toLowerCase().replace(/:\d+$/, "");
  const from = hostname(input.host);
  if (!from.endsWith(".vercel.app")) return null;
  const origin = input.publicBaseUrl.replace(/\/+$/, "");
  let target: string;
  try {
    target = new URL(origin).host;
  } catch {
    return null;
  }
  // The public origin is itself on .vercel.app: redirecting to it would loop.
  if (hostname(target) === from) return null;
  return `${origin}${input.path}${input.search ?? ""}`;
}
