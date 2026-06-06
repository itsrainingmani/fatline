import { FATLINE_TICKET_PREFIX } from "./constants.js";
import { FatlineError } from "./errors.js";

export interface FatlineTicket {
  irohTicket: string;
}

export function encodeFatlineTicket(ticket: FatlineTicket): string {
  const json = JSON.stringify(ticket);
  return FATLINE_TICKET_PREFIX + Buffer.from(json, "utf8").toString("base64url");
}

export function decodeFatlineTicket(value: string): FatlineTicket {
  if (!value.startsWith(FATLINE_TICKET_PREFIX)) {
    throw new FatlineError("expected a fatline raw ticket", "INVALID_TICKET");
  }

  try {
    const raw = value.slice(FATLINE_TICKET_PREFIX.length);
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as unknown;
    if (!isRecord(parsed) || typeof parsed.irohTicket !== "string") {
      throw new Error("invalid ticket shape");
    }
    return {
      irohTicket: parsed.irohTicket
    };
  } catch (error) {
    if (error instanceof FatlineError) throw error;
    throw new FatlineError("raw ticket could not be decoded", "INVALID_TICKET");
  }
}

export function isRawTicket(value: string): boolean {
  return value.startsWith(FATLINE_TICKET_PREFIX);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
