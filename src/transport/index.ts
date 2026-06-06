export interface Listener {
  irohTicket: string;
  receive(): Promise<string>;
  close(): Promise<void>;
}

export interface Transport {
  createListener(): Promise<Listener>;
  send(irohTicket: string, text: string): Promise<void>;
}

export async function createTransport(): Promise<Transport> {
  const { IrohTransport } = await import("./iroh.js");
  return new IrohTransport();
}
