/**
 * The production content-security-policy, built per request so that Next's own inline
 * scripts can carry a nonce instead of a blanket 'unsafe-inline' (security-scan finding:
 * "CSP config allows inline javascript").
 *
 * - 'strict-dynamic' lets scripts that the nonce-marked app bundle inserts — like Tally's
 *   feedback script, loaded on first click (src/feedback/tally.ts) — run without their host
 *   being allowlisted; in fact browsers that understand 'strict-dynamic' ignore host
 *   allowlists, so they are kept only as a fallback for old CSP-2 browsers that know the
 *   nonce but not 'strict-dynamic'.
 * - style-src keeps 'unsafe-inline': the canvas positions nodes with React style attributes
 *   (style={{ left, top }}), whose values are computed at run time and can therefore never
 *   be pinned down with hashes or nonces (security-scan finding: "CSP config allows inline
 *   CSS").
 * - The nonce is new on every request, generated in src/proxy.ts and read from the request's
 *   own Content-Security-Policy header by Next, which marks its runtime scripts with it.
 * - Next prerenders the framework error pages (404, global error), whose scripts cannot
 *   carry the request's nonce; they stay visible but cannot hydrate. Every other page is
 *   dynamically rendered and nonce-marked.
 */
export function contentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://tally.so`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self' https://tally.so https://eu.i.posthog.com https://eu-assets.i.posthog.com https://eu.posthog.com",
    "frame-src https://tally.so",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}
