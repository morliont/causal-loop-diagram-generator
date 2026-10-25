import { describe, expect, it } from "vitest";
import { domainRedirectTarget } from "./domainRedirect";

const BASE = "https://loops.thijsmorlion.com";
const prod = { vercelEnv: "production", publicBaseUrl: BASE };

describe("domainRedirectTarget", () => {
  it("sends a production .vercel.app host to the public origin", () => {
    expect(domainRedirectTarget({ ...prod, host: "loops-abc.vercel.app", path: "/" })).toBe(
      `${BASE}/`,
    );
  });

  it("keeps the path and the query", () => {
    expect(
      domainRedirectTarget({ ...prod, host: "x.vercel.app", path: "/d/abc", search: "?a=1&b=2" }),
    ).toBe(`${BASE}/d/abc?a=1&b=2`);
  });

  it("redirects /mcp and /api the same way", () => {
    expect(domainRedirectTarget({ ...prod, host: "x.vercel.app", path: "/mcp" })).toBe(
      `${BASE}/mcp`,
    );
    expect(domainRedirectTarget({ ...prod, host: "x.vercel.app", path: "/api/shared/abc" })).toBe(
      `${BASE}/api/shared/abc`,
    );
  });

  it("ignores the port and the case of the host", () => {
    expect(domainRedirectTarget({ ...prod, host: "X.Vercel.App:443", path: "/" })).toBe(`${BASE}/`);
  });

  it("does nothing in preview or development", () => {
    for (const vercelEnv of ["preview", "development", undefined]) {
      expect(
        domainRedirectTarget({ ...prod, vercelEnv, host: "x.vercel.app", path: "/" }),
      ).toBeNull();
    }
  });

  it("does nothing on the custom host or localhost", () => {
    expect(domainRedirectTarget({ ...prod, host: "loops.thijsmorlion.com", path: "/" })).toBeNull();
    expect(domainRedirectTarget({ ...prod, host: "localhost:3000", path: "/" })).toBeNull();
  });

  it("does nothing when the public origin is unset", () => {
    expect(
      domainRedirectTarget({ ...prod, publicBaseUrl: undefined, host: "x.vercel.app", path: "/" }),
    ).toBeNull();
    expect(
      domainRedirectTarget({ ...prod, publicBaseUrl: "", host: "x.vercel.app", path: "/" }),
    ).toBeNull();
  });

  it("does not loop when the public origin is itself a .vercel.app host", () => {
    expect(
      domainRedirectTarget({
        vercelEnv: "production",
        publicBaseUrl: "https://x.vercel.app/",
        host: "x.vercel.app",
        path: "/",
      }),
    ).toBeNull();
  });

  it("tolerates a trailing slash on the public origin", () => {
    expect(
      domainRedirectTarget({
        ...prod,
        publicBaseUrl: `${BASE}/`,
        host: "x.vercel.app",
        path: "/a",
      }),
    ).toBe(`${BASE}/a`);
  });
});
