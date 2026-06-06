import { describe, expect, it } from "vitest";
import { applyFixedWindowRateLimit, clampTtlSeconds, generateCode, isCode } from "../worker/core.js";

describe("rendezvous core", () => {
  it("generates human-readable codes", () => {
    const code = generateCode((array) => {
      array[0] = 0;
      return array;
    });

    expect(code).toBe("amber-arch-00000");
    expect(isCode(code)).toBe(true);
  });

  it("clamps ttl values", () => {
    expect(clampTtlSeconds(undefined, 60, 300)).toBe(60);
    expect(clampTtlSeconds(0, 60, 300)).toBe(1);
    expect(clampTtlSeconds(999, 60, 300)).toBe(300);
    expect(clampTtlSeconds(12.9, 60, 300)).toBe(12);
  });
});

describe("rate limiter", () => {
  it("allows requests until the configured limit is exceeded", () => {
    const first = applyFixedWindowRateLimit(undefined, 2, 60, 1000);
    expect(first).toMatchObject({
      allowed: true,
      remaining: 1
    });

    const second = applyFixedWindowRateLimit(first.state, 2, 60, 2000);
    expect(second).toMatchObject({
      allowed: true,
      remaining: 0
    });

    const third = applyFixedWindowRateLimit(second.state, 2, 60, 3000);
    expect(third).toMatchObject({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 58
    });
  });
});
