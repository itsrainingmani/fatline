import { describe, expect, it } from "vitest";
import { decodePayload, encodePayload } from "../src/shared/protocol.js";
import { decodeFatlineTicket, encodeFatlineTicket, isRawTicket } from "../src/shared/ticket.js";
import { parseTtlSeconds } from "../src/shared/ttl.js";

describe("tickets", () => {
  it("round-trips raw fatline tickets", () => {
    const encoded = encodeFatlineTicket({ irohTicket: "iroh-ticket" });
    expect(isRawTicket(encoded)).toBe(true);
    expect(decodeFatlineTicket(encoded)).toEqual({ irohTicket: "iroh-ticket" });
  });
});

describe("ttl parsing", () => {
  it("parses common ttl units into seconds", () => {
    expect(parseTtlSeconds("500ms")).toBe(1);
    expect(parseTtlSeconds("60s")).toBe(60);
    expect(parseTtlSeconds("5m")).toBe(300);
    expect(parseTtlSeconds("1h")).toBe(3600);
  });
});

describe("payload protocol", () => {
  it("frames and decodes text payloads", () => {
    const payload = encodePayload("hello");
    expect(decodePayload(payload)).toBe("hello");
  });
});
