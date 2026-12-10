import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../../src/server.js";

// Sobe o servidor e um cliente MCP no mesmo processo, sem stdio.
export async function conectar(): Promise<Client> {
  const [ladoCliente, ladoServidor] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "testes", version: "0.0.0" });
  await Promise.all([createServer().connect(ladoServidor), client.connect(ladoCliente)]);
  return client;
}

export function textoDe(resultado: Awaited<ReturnType<Client["callTool"]>>): string {
  const [primeiro] = resultado.content as { type: string; text: string }[];
  return primeiro.text;
}
