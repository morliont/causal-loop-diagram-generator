import { afterEach, describe, expect, it, vi } from "vitest";
import { baseUrl, getRepo, publicOrigin } from "./server";

afterEach(() => vi.unstubAllEnvs());

describe("baseUrl", () => {
  it("uses PUBLIC_BASE_URL without a trailing slash", () => {
    vi.stubEnv("PUBLIC_BASE_URL", "https://loops.example.com/");
    expect(baseUrl()).toBe("https://loops.example.com");
  });

  it("uses the branch URL on a preview, over PUBLIC_BASE_URL", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_BRANCH_URL", "app-git-feat.vercel.app");
    vi.stubEnv("VERCEL_URL", "app-abc.vercel.app");
    vi.stubEnv("PUBLIC_BASE_URL", "https://loops.example.com");
    expect(baseUrl()).toBe("https://app-git-feat.vercel.app");
  });

  it("falls back to VERCEL_URL on a preview without a branch URL", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_BRANCH_URL", "");
    vi.stubEnv("VERCEL_URL", "app-abc.vercel.app");
    expect(baseUrl()).toBe("https://app-abc.vercel.app");
  });

  it("in production without PUBLIC_BASE_URL logs one error naming it and throws", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("PUBLIC_BASE_URL", "");
    expect(() => baseUrl()).toThrow();
    expect(publicOrigin()).toBeUndefined();
    expect(error.mock.calls[0]?.[0]).toContain("PUBLIC_BASE_URL");
    error.mockRestore();
  });
});

describe("getRepo", () => {
  it("uses memory on a preview without a database", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("KV_REST_API_URL", "");
    expect(() => getRepo()).not.toThrow();
  });

  it("throws in production without a database", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("KV_REST_API_URL", "");
    expect(() => getRepo()).toThrow(/must be set in production/);
  });
});
