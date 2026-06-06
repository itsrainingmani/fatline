import { MAX_PAYLOAD_BYTES, PROTOCOL_VERSION } from "./constants.js";
import { FatlineError } from "./errors.js";

export interface PayloadHeader {
  version: number;
  kind: "text";
  bytes: number;
  copyHint: boolean;
}

export function encodePayload(text: string, copyHint = false): Uint8Array {
  const body = Buffer.from(text, "utf8");
  if (body.byteLength > MAX_PAYLOAD_BYTES) {
    throw new FatlineError(`payload exceeds ${MAX_PAYLOAD_BYTES} bytes`, "PAYLOAD_TOO_LARGE");
  }

  const header: PayloadHeader = {
    version: PROTOCOL_VERSION,
    kind: "text",
    bytes: body.byteLength,
    copyHint
  };
  const headerBytes = Buffer.from(`${JSON.stringify(header)}\n`, "utf8");
  return Buffer.concat([headerBytes, body]);
}

export function decodePayload(bytes: Uint8Array): string {
  const buffer = Buffer.from(bytes);
  const newline = buffer.indexOf(0x0a);
  if (newline < 0) {
    throw new FatlineError("payload is missing a protocol header", "INVALID_PAYLOAD");
  }

  const header = JSON.parse(buffer.subarray(0, newline).toString("utf8")) as PayloadHeader;
  if (header.version !== PROTOCOL_VERSION || header.kind !== "text") {
    throw new FatlineError("payload protocol version is not supported", "INVALID_PAYLOAD");
  }
  const body = buffer.subarray(newline + 1);
  if (body.byteLength !== header.bytes) {
    throw new FatlineError("payload length did not match header", "INVALID_PAYLOAD");
  }
  if (body.byteLength > MAX_PAYLOAD_BYTES) {
    throw new FatlineError(`payload exceeds ${MAX_PAYLOAD_BYTES} bytes`, "PAYLOAD_TOO_LARGE");
  }

  return body.toString("utf8");
}
