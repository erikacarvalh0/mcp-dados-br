# mcp-dados-br

An [MCP (Model Context Protocol)](https://modelcontextprotocol.io) server that gives AI assistants access to Brazilian public data, straight from official government APIs.

## Tools

| Tool | Description | Input | Source |
|------|-------------|-------|--------|
| `selic_atual` | Returns the most recent Selic target rate (Brazil's benchmark interest rate) and its reference date. | — | [Banco Central do Brasil (SGS, series 432)](https://dadosabertos.bcb.gov.br/) |
| `listar_municipios` | Lists all municipalities of a Brazilian state, with the total count. | `uf`: two-letter state code (e.g. `SP`, `RJ`, `BA`) | [IBGE Localidades API](https://servicodados.ibge.gov.br/api/docs/localidades) |

Both APIs are public and need no API key.

### Example prompts

- "What is the current Selic rate?"
- "Which municipalities in Bahia start with E?"
- "How many municipalities are there in São Paulo?"

## Requirements

- Node.js 18 or later (the server uses the built-in `fetch`)

## Installation

```bash
git clone https://github.com/erikacarvalh0/mcp-dados-br.git
cd mcp-dados-br
npm install
```

## Usage

The server talks over stdio, so an MCP client starts it for you. It runs the TypeScript source directly with [`tsx`](https://github.com/privatenumber/tsx), with no build step.

### Claude Code

```bash
claude mcp add dados-br -- npx tsx /absolute/path/to/mcp-dados-br/src/index.ts
```

### Claude Desktop and other MCP clients

Add this to your client's MCP configuration (for Claude Desktop, `claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "dados-br": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/to/mcp-dados-br/src/index.ts"]
    }
  }
}
```

### Testing with the MCP Inspector

```bash
npx @modelcontextprotocol/inspector npx tsx src/index.ts
```

## Project structure

```
src/
  index.ts   # server definition and tools
```

## Adding a tool

Tools are registered with `server.registerTool` in `src/index.ts`. Each one takes a name, a description, a [Zod](https://zod.dev) input schema and an async handler that returns text content:

```ts
server.registerTool(
  "my_tool",
  {
    description: "What the tool does",
    inputSchema: { param: z.string() },
  },
  async ({ param }) => ({
    content: [{ type: "text", text: `Result for ${param}` }],
  })
);
```

## License

[MIT](LICENSE)
