import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "./contentSecurityPolicy";

const NONCE = "abc123==";

describe("contentSecurityPolicy", () => {
  it("marks the one nonce inside script-src, with strict-dynamic", () => {
    expect(contentSecurityPolicy(NONCE)).toContain(
      `script-src 'self' 'nonce-${NONCE}' 'strict-dynamic'`,
    );
  });

  it("does not allow inline javascript", () => {
    const scriptSrc = contentSecurityPolicy(NONCE)
      .split("; ")
      .find((directive) => directive.startsWith("script-src "));
    expect(scriptSrc).not.toContain("'unsafe-inline'");
  });

  it("keeps inline styles for the canvas style attributes", () => {
    expect(contentSecurityPolicy(NONCE)).toContain("style-src 'self' 'unsafe-inline'");
  });

  it("keeps the frame and form protections", () => {
    const policy = contentSecurityPolicy(NONCE);
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("frame-src https://tally.so");
    expect(policy).toContain("form-action 'self'");
    expect(policy).toContain("object-src 'none'");
  });

  it("differs per nonce, so one request's nonce allows nothing on another", () => {
    expect(contentSecurityPolicy(NONCE)).not.toBe(contentSecurityPolicy("other=="));
  });

  it("still lets old CSP-2 browsers load the Tally script from its host", () => {
    expect(contentSecurityPolicy(NONCE)).toContain("https://tally.so");
  });
});
