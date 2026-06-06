import { ALPN } from "../shared/constants.js";
import { FatlineError } from "../shared/errors.js";
import { decodePayload, encodePayload } from "../shared/protocol.js";
import type { Listener, Transport } from "./index.js";

interface NodeAddr {
  nodeId: string;
  relayUrl?: string;
  addresses?: string[];
}

interface IrohModule {
  Iroh: {
    memory(options?: Record<string, unknown>): Promise<IrohNode>;
  };
}

interface IrohNode {
  net: {
    nodeAddr(): Promise<NodeAddr>;
  };
  node: {
    endpoint(): Endpoint;
    shutdown(): Promise<void>;
  };
}

interface Endpoint {
  connect(nodeAddr: NodeAddr, alpn: Uint8Array): Promise<Connection>;
}

interface Connection {
  openBi(): Promise<BiStream>;
  acceptBi(): Promise<BiStream>;
}

interface BiStream {
  send: SendStream;
  recv: RecvStream;
}

interface SendStream {
  writeAll(bytes: Uint8Array): Promise<void>;
  finish(): Promise<void>;
}

interface RecvStream {
  readToEnd(sizeLimit: number): Promise<Buffer>;
}

type ProtocolHandler = {
  accept: (error: Error | null, connection: Connection) => void;
  shutdown?: () => void;
};

const ALPN_BYTES = new TextEncoder().encode(ALPN);
const READ_LIMIT = 1024 * 1024 + 4096;

export class IrohTransport implements Transport {
  async createListener(): Promise<Listener> {
    const pendingConnections: Connection[] = [];
    const waiters: Array<(connection: Connection) => void> = [];

    const iroh = await loadIroh();
    const node = await iroh.Iroh.memory({
      protocols: {
        [ALPN]: (): ProtocolHandler => ({
          accept: (error, connection) => {
            if (error) {
              throw error;
            }
            const waiter = waiters.shift();
            if (waiter) waiter(connection);
            else pendingConnections.push(connection);
          }
        })
      }
    });

    return {
      irohTicket: JSON.stringify(await node.net.nodeAddr()),
      receive: async () => {
        const connection = pendingConnections.shift() ?? await new Promise<Connection>((resolve) => waiters.push(resolve));
        const stream = await connection.acceptBi();
        const bytes = await stream.recv.readToEnd(READ_LIMIT);
        return decodePayload(bytes);
      },
      close: async () => {
        await node.node.shutdown();
      }
    };
  }

  async send(irohTicket: string, text: string): Promise<void> {
    const iroh = await loadIroh();
    const node = await iroh.Iroh.memory();
    try {
      const target = parseNodeAddr(irohTicket);
      const connection = await node.node.endpoint().connect(target, ALPN_BYTES);
      const stream = await connection.openBi();
      await stream.send.writeAll(encodePayload(text));
      await stream.send.finish();
    } finally {
      await node.node.shutdown();
    }
  }
}

async function loadIroh(): Promise<IrohModule> {
  try {
    return await import("@number0/iroh") as unknown as IrohModule;
  } catch (error) {
    throw new FatlineError(
      `could not load @number0/iroh: ${error instanceof Error ? error.message : String(error)}`,
      "IROH_UNAVAILABLE"
    );
  }
}

function parseNodeAddr(value: string): NodeAddr {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (isNodeAddr(parsed)) return parsed;
  } catch {
    // handled below
  }
  throw new FatlineError("Iroh ticket is not a valid node address", "INVALID_IROH_TICKET");
}

function isNodeAddr(value: unknown): value is NodeAddr {
  return typeof value === "object" &&
    value !== null &&
    typeof (value as NodeAddr).nodeId === "string" &&
    ((value as NodeAddr).relayUrl === undefined || typeof (value as NodeAddr).relayUrl === "string") &&
    ((value as NodeAddr).addresses === undefined || Array.isArray((value as NodeAddr).addresses));
}
