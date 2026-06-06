import { stdin as input } from "node:process";
import clipboard from "clipboardy";
import { FatlineError } from "../shared/errors.js";

export async function readTextPayload(textArgs: string[], paste: boolean): Promise<string> {
  if (paste) {
    return clipboard.read();
  }

  if (textArgs.length > 0) {
    return textArgs.join(" ");
  }

  if (!input.isTTY) {
    const chunks: Buffer[] = [];
    for await (const chunk of input) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks).toString("utf8").replace(/\n$/, "");
  }

  throw new FatlineError("provide text, pipe stdin, or use --paste", "MISSING_TEXT");
}
