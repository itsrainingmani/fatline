import { DEFAULT_TTL_SECONDS } from "./constants.js";
import { FatlineError } from "./errors.js";

const TTL_PATTERN = /^(\d+)(ms|s|m|h)?$/;

export function parseTtlSeconds(input: string | undefined): number {
  if (!input) return DEFAULT_TTL_SECONDS;

  const match = TTL_PATTERN.exec(input.trim());
  if (!match) {
    throw new FatlineError("ttl must look like 60s, 5m, or 1h", "INVALID_TTL");
  }

  const amount = Number(match[1]);
  const unit = match[2] ?? "s";
  const seconds =
    unit === "ms" ? Math.ceil(amount / 1000) :
    unit === "m" ? amount * 60 :
    unit === "h" ? amount * 3600 :
    amount;

  if (!Number.isSafeInteger(seconds) || seconds <= 0) {
    throw new FatlineError("ttl must be greater than zero", "INVALID_TTL");
  }

  return seconds;
}
