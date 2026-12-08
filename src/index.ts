import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({ name: "dados-br", version: "0.1.0" });

server.registerTool(
  "selic_atual",
  {
    description: "Retorna a meta da taxa Selic mais recente (Banco Central)",
    inputSchema: {},
  },
  async () => {
    const res = await fetch(
      "https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json"
    );
    const [dado] = await res.json();
    return {
      content: [{ type: "text", text: `Meta Selic: ${dado.valor}% a.a. (data de referência do BC: ${dado.data})` }],
    };
  }
);

server.registerTool(
  "listar_municipios",
  {
    description: "Lista os municípios de um estado brasileiro. Recebe a sigla da UF, ex.: PE, SP.",
    inputSchema: { uf: z.string().length(2) },
  },
  async ({ uf }) => {
    const res = await fetch(
      `https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf.toUpperCase()}/municipios`
    );
    const municipios = await res.json();
    const nomes = municipios.map((m: any) => m.nome).join(", ");
    return {
      content: [{ type: "text", text: `${municipios.length} municípios em ${uf.toUpperCase()}: ${nomes}` }],
    };
  }
);

await server.connect(new StdioServerTransport());