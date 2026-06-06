import { DEFAULT_RENDEZVOUS_URL } from "../shared/constants.js";
import { FatlineError } from "../shared/errors.js";

export interface PublishedCode {
  code: string;
  expiresAt: string;
}

export interface ResolvedCode {
  irohTicket: string;
}

export function rendezvousUrl(): string {
  return process.env.FATLINE_RENDEZVOUS_URL ?? DEFAULT_RENDEZVOUS_URL;
}

export async function publishTicket(irohTicket: string, ttlSeconds: number): Promise<PublishedCode> {
  const response = await fetch(`${rendezvousUrl()}/v1/codes`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ irohTicket, ttlSeconds })
  });

  if (!response.ok) {
    throw new FatlineError(`rendezvous publish failed: ${await response.text()}`, "RENDEZVOUS_FAILED");
  }

  return response.json() as Promise<PublishedCode>;
}

export async function resolveCode(code: string): Promise<ResolvedCode> {
  const response = await fetch(`${rendezvousUrl()}/v1/codes/${encodeURIComponent(code)}`);
  if (!response.ok) {
    throw new FatlineError(`rendezvous resolve failed: ${await response.text()}`, "RENDEZVOUS_FAILED");
  }
  return response.json() as Promise<ResolvedCode>;
}

export async function deleteCode(code: string): Promise<void> {
  await fetch(`${rendezvousUrl()}/v1/codes/${encodeURIComponent(code)}`, { method: "DELETE" }).catch(() => undefined);
}
