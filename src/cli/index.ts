#!/usr/bin/env node
import { program } from "commander";
import clipboard from "clipboardy";
import { createTransport } from "../transport/index.js";
import { isFatlineError } from "../shared/errors.js";
import { decodeFatlineTicket, encodeFatlineTicket, isRawTicket } from "../shared/ticket.js";
import { parseTtlSeconds } from "../shared/ttl.js";
import { readTextPayload } from "./input.js";
import { deleteCode, publishTicket, resolveCode } from "./rendezvous.js";

interface ListenOptions {
  raw?: boolean;
  multi?: boolean;
  ttl?: string;
  copyCode?: boolean;
}

interface SendOptions {
  raw?: boolean;
  paste?: boolean;
}

program
  .name("fatline")
  .usage("[listen-options] | send [send-options] <code-or-ticket> [text...]")
  .description("Ephemeral text transfer between devices. Runs listen by default.")
  .version("0.1.0")
  .option("--raw", "skip rendezvous and print only a raw ticket")
  .option("--multi", "keep listening; short codes are still one-time, raw tickets can be reused")
  .option("--ttl <ttl>", "rendezvous code lifetime, for example 60s or 5m")
  .option("--copy-code", "copy the rendezvous code to the clipboard")
  .action(async (options: ListenOptions) => {
    await listen(options);
  });

program
  .command("listen")
  .description("Print a short code and receive text from another device. This is the default command.")
  .option("--raw", "skip rendezvous and print only a raw ticket")
  .option("--multi", "keep listening; short codes are still one-time, raw tickets can be reused")
  .option("--ttl <ttl>", "rendezvous code lifetime, for example 60s or 5m")
  .option("--copy-code", "copy the rendezvous code to the clipboard")
  .action(async (options: ListenOptions) => {
    await listen(options);
  });

program
  .command("send")
  .description("Send text to a rendezvous code or raw ticket.")
  .argument("<code-or-ticket>")
  .argument("[text...]", "text to send; stdin is used when omitted")
  .option("--raw", "treat the destination as a raw fatline ticket")
  .option("--paste", "read text from the clipboard")
  .action(async (destination: string, text: string[], options: SendOptions) => {
    await send(destination, text, options);
  });

program.parseAsync().catch((error: unknown) => {
  const message = isFatlineError(error) || error instanceof Error ? error.message : String(error);
  console.error(`fatline: ${message}`);
  process.exitCode = 1;
});

async function listen(options: ListenOptions): Promise<void> {
  const transport = await createTransport();
  const listener = await transport.createListener();
  let code: string | undefined;

  const rawTicket = encodeFatlineTicket({ irohTicket: listener.irohTicket });

  if (options.raw) {
    printRawListenReady(rawTicket, Boolean(options.multi));
  } else {
    const ttlSeconds = parseTtlSeconds(options.ttl);
    const published = await publishTicket(listener.irohTicket, ttlSeconds);
    code = published.code;
    if (options.copyCode) {
      await clipboard.write(code);
    }
    printListenReady({
      code,
      copied: Boolean(options.copyCode),
      expiresAt: published.expiresAt,
      multi: Boolean(options.multi)
    });
  }

  let restoreTerminal = () => {};
  const shutdown = async () => {
    restoreTerminal();
    if (code) await deleteCode(code);
    await listener.close();
  };
  restoreTerminal = prepareInterruptHandler(async () => {
    await shutdown();
    process.exit(130);
  });

  try {
    do {
      const text = await listener.receive();
      printReceivedAt();
      process.stdout.write(text);
      if (!text.endsWith("\n")) process.stdout.write("\n");
    } while (options.multi);
  } finally {
    await shutdown();
  }
}

async function send(destination: string, textArgs: string[], options: SendOptions): Promise<void> {
  const text = await readTextPayload(textArgs, Boolean(options.paste));
  const transport = await createTransport();

  const ticket = options.raw || isRawTicket(destination)
    ? decodeFatlineTicket(destination)
    : {
        irohTicket: (await resolveCode(destination)).irohTicket
      };

  await transport.send(ticket.irohTicket, text);
}

function printListenReady(options: {
  code: string;
  copied: boolean;
  expiresAt: string;
  multi: boolean;
}): void {
  const expiresAt = formatExpiry(options.expiresAt);

  console.error("");
  console.error(`  Code      ${options.code}`);
  console.error(`  Send      fatline send ${options.code} "hello"`);
  console.error(`  Expires   ${expiresAt}`);
  if (options.copied) {
    console.error("  Copied    yes");
  }
  if (options.multi) {
    console.error("  Note      Short codes resolve once. Use --raw --multi for repeated sends.");
  }
  console.error("");
}

function printRawListenReady(rawTicket: string, multi: boolean): void {
  console.error("");
  console.error(`  Ticket    ${rawTicket}`);
  console.error(`  Send      fatline send --raw ${shellQuote(rawTicket)} "hello"`);
  if (multi) {
    console.error(`  Reuse     This raw ticket can receive multiple sends until Ctrl-C.`);
  }
  console.error("");
}

function formatExpiry(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit"
  });
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function printReceivedAt(): void {
  console.error(`[received ${formatClock(new Date())}]`);
}

function formatClock(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit"
  });
}

function prepareInterruptHandler(onInterrupt: () => Promise<void>): () => void {
  let restored = false;
  const stdin = process.stdin;
  const onData = (chunk: Buffer) => {
    if (chunk.includes(0x03)) {
      process.stderr.write("\n");
      onInterrupt().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`fatline: ${message}`);
        process.exit(1);
      });
    }
  };
  const onSigint = () => {
    process.stderr.write("\n");
    onInterrupt().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`fatline: ${message}`);
      process.exit(1);
    });
  };

  const restore = () => {
    if (restored) return;
    restored = true;
    if (stdin.isTTY && typeof stdin.setRawMode === "function") {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
    } else {
      process.off("SIGINT", onSigint);
    }
  };

  if (stdin.isTTY && typeof stdin.setRawMode === "function") {
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  } else {
    process.once("SIGINT", onSigint);
  }

  return restore;
}
