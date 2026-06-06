/// <reference types="@cloudflare/workers-types" />
import { DurableObject } from "cloudflare:workers";
import { applyFixedWindowRateLimit, clampTtlSeconds, generateCode, type RateLimitState } from "./core.js";

interface Env {
  CODES: DurableObjectNamespace<CodeObject>;
  RATE_LIMITS: DurableObjectNamespace<RateLimitObject>;
  DEFAULT_TTL_SECONDS: string;
  MAX_TTL_SECONDS: string;
  MAX_TICKET_BYTES: string;
}

interface CodeRecord {
  irohTicket: string;
  createdAt: number;
  expiresAt: number;
  consumedAt?: number;
}

interface RateLimitConfig {
  limit: number;
  windowSeconds: number;
}

const RATE_LIMITS = {
  create: { limit: 20, windowSeconds: 60 },
  resolve: { limit: 120, windowSeconds: 60 },
  delete: { limit: 120, windowSeconds: 60 }
} satisfies Record<string, RateLimitConfig>;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/v1/codes") {
      const limited = await enforceRateLimit(request, env, "create");
      if (limited) return limited;
      return createCode(request, env);
    }

    const match = /^\/v1\/codes\/([a-z]+-[a-z]+-[a-z0-9]{5})$/.exec(url.pathname);
    if (match) {
      const limited = await enforceRateLimit(request, env, request.method === "DELETE" ? "delete" : "resolve");
      if (limited) return limited;
      const stub = env.CODES.getByName(match[1]);
      return stub.fetch(request);
    }

    if (request.method === "GET" && url.pathname === "/health") {
      return Response.json({ ok: true });
    }

    return new Response("not found", { status: 404 });
  }
};

export class CodeObject extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    if (request.method === "PUT") return this.put(request);
    if (request.method === "GET") return this.resolve();
    if (request.method === "DELETE") return this.delete();
    return new Response("method not allowed", { status: 405 });
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.delete("record");
  }

  private async put(request: Request): Promise<Response> {
    const existing = await this.ctx.storage.get<CodeRecord>("record");
    if (existing && !existing.consumedAt && existing.expiresAt > Date.now()) {
      return new Response("code already exists", { status: 409 });
    }

    const record = await request.json<CodeRecord>();
    await this.ctx.storage.put("record", record);
    await this.ctx.storage.setAlarm(record.expiresAt);
    return Response.json({ ok: true });
  }

  private async resolve(): Promise<Response> {
    const record = await this.ctx.storage.get<CodeRecord>("record");
    const now = Date.now();

    if (!record) return new Response("code not found", { status: 404 });
    if (record.consumedAt) return new Response("code already consumed", { status: 410 });
    if (record.expiresAt <= now) {
      await this.ctx.storage.delete("record");
      return new Response("code expired", { status: 410 });
    }

    await this.ctx.storage.put("record", { ...record, consumedAt: now });
    await this.ctx.storage.setAlarm(now + 60_000);
    return Response.json({ irohTicket: record.irohTicket });
  }

  private async delete(): Promise<Response> {
    await this.ctx.storage.delete("record");
    return new Response(null, { status: 204 });
  }
}

export class RateLimitObject extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "POST") {
      return new Response("method not allowed", { status: 405 });
    }

    const config = await request.json<RateLimitConfig>();
    const decision = applyFixedWindowRateLimit(
      await this.ctx.storage.get<RateLimitState>("state"),
      config.limit,
      config.windowSeconds,
      Date.now()
    );
    await this.ctx.storage.put("state", decision.state);
    await this.ctx.storage.setAlarm(decision.resetAt);

    return Response.json({
      allowed: decision.allowed,
      remaining: decision.remaining,
      resetAt: decision.resetAt,
      retryAfterSeconds: decision.retryAfterSeconds
    });
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.delete("state");
  }
}

async function createCode(request: Request, env: Env): Promise<Response> {
  const body = await request.json<{ irohTicket?: unknown; ttlSeconds?: unknown }>().catch(() => null);
  if (!body || typeof body.irohTicket !== "string") {
    return new Response("irohTicket is required", { status: 400 });
  }

  const maxTicketBytes = Number(env.MAX_TICKET_BYTES || "8192");
  if (new TextEncoder().encode(body.irohTicket).byteLength > maxTicketBytes) {
    return new Response("irohTicket is too large", { status: 413 });
  }

  const maxTtlSeconds = Number(env.MAX_TTL_SECONDS || "300");
  const defaultTtlSeconds = Number(env.DEFAULT_TTL_SECONDS || "60");
  const ttlSeconds = clampTtlSeconds(body.ttlSeconds, defaultTtlSeconds, maxTtlSeconds);
  const now = Date.now();
  const record: CodeRecord = {
    irohTicket: body.irohTicket,
    createdAt: now,
    expiresAt: now + ttlSeconds * 1000
  };

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = generateCode();
    const stub = env.CODES.getByName(code);
    const response = await stub.fetch("https://fatline.internal/", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(record)
    });

    if (response.ok) {
      return Response.json({
        code,
        expiresAt: new Date(record.expiresAt).toISOString()
      });
    }
  }

  return new Response("could not allocate a code", { status: 503 });
}

async function enforceRateLimit(request: Request, env: Env, action: keyof typeof RATE_LIMITS): Promise<Response | null> {
  const key = await rateLimitKey(request, action);
  const response = await env.RATE_LIMITS.getByName(key).fetch("https://fatline.internal/rate-limit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(RATE_LIMITS[action])
  });
  const result = await response.json<{
    allowed: boolean;
    remaining: number;
    resetAt: number;
    retryAfterSeconds: number;
  }>();

  if (result.allowed) return null;

  return new Response("rate limit exceeded", {
    status: 429,
    headers: {
      "retry-after": String(result.retryAfterSeconds),
      "x-ratelimit-limit": String(RATE_LIMITS[action].limit),
      "x-ratelimit-remaining": String(result.remaining),
      "x-ratelimit-reset": String(Math.ceil(result.resetAt / 1000))
    }
  });
}

async function rateLimitKey(request: Request, action: string): Promise<string> {
  const ip = request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${action}:${hash}`;
}
