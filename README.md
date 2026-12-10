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

## Tests

The tests call each tool through an in-memory MCP client and replay recorded responses from the IBGE and Banco Central APIs, so they run offline and in CI without touching the live APIs. Recordings live in `test/__gravacoes__/` (one JSON file per scenario, managed by [nock](https://github.com/nock/nock) `back`). Running the tests needs Node.js 22.20 or later.

```bash
npm test               # replay only; any unrecorded request fails (lockdown)
npm run test:gravar    # record what is missing, keep existing recordings
npm run test:regravar  # delete and re-record the recordings used by the tests you run
```

To re-record a single scenario, filter by test name: `npm run test:regravar -- -t "Selic"`. Review the JSON diff before committing; `test/gravacoes.test.ts` fails if a recording looks like it holds a secret.

CI (`.github/workflows/testes.yml`) runs `npm test` on every push and pull request. A weekly workflow (`apis-ao-vivo.yml`) runs the same tests against the live APIs to catch changes in their responses.

## Project structure

```
src/
  index.ts   # stdio entry point
  server.ts  # server definition and tools (createServer)
test/
  ferramentas.test.ts  # one test per tool scenario, replayed from recordings
  gravacoes.test.ts    # secret scan over the recordings
  helpers/             # in-memory MCP client and recording setup
  __gravacoes__/       # recorded API responses
```

## Adding a tool

Tools are registered with `server.registerTool` in `src/server.ts`. Each one takes a name, a description, a [Zod](https://zod.dev) input schema and an async handler that returns text content:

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
