# mcp-dados-br

Servidor [MCP (Model Context Protocol)](https://modelcontextprotocol.io) que dá a assistentes de IA acesso a dados públicos do Brasil, direto das APIs oficiais do **IBGE** e do **Banco Central**. Nenhuma das duas pede chave de API.

![Claude respondendo quantos municípios tem Roraima, a população de Boa Vista e o IPCA de dezembro de 2024 com as ferramentas do mcp-dados-br](docs/demo.gif)

## Instalação

Precisa de [Node.js](https://nodejs.org) 20.10 ou mais recente.

**Claude Code**, em uma linha:

```bash
claude mcp add dados-br -- npx -y mcp-dados-br
```

**Claude Desktop e outros clientes MCP**: acrescente isto à configuração de servidores MCP do cliente (no Claude Desktop, o arquivo `claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "dados-br": {
      "command": "npx",
      "args": ["-y", "mcp-dados-br"]
    }
  }
}
```

O servidor fala por stdio: o cliente o inicia sozinho, não há nada para deixar rodando.

## Ferramentas

| Ferramenta | O que faz | Entrada | Fonte |
|---|---|---|---|
| `listar_municipios` | Lista os municípios de um estado, com o código IBGE de cada um. | `uf`: sigla com 2 letras (`PE`, `SP`) | [IBGE Localidades](https://servicodados.ibge.gov.br/api/docs/localidades) |
| `consultar_agregado_ibge` | Consulta um agregado do SIDRA para um município. Ex.: população estimada = agregado `6579`, variável `9324`. | `agregado`, `variavel`, `id_municipio` (7 dígitos), `periodo` (`2024` ou `-1` para o mais recente) | [IBGE Agregados (SIDRA)](https://servicodados.ibge.gov.br/api/docs/agregados?versao=3) |
| `buscar_serie_bcb` | Busca uma série do SGS do Banco Central: o valor mais recente ou um período. | `serie`: nome do catálogo ou código do SGS; `data_inicial` e `data_final` opcionais (`dd/mm/aaaa`) | [Banco Central (SGS)](https://dadosabertos.bcb.gov.br/) |

Séries com nome no catálogo: **Selic meta** (432), **IPCA mensal** (433), **IPCA acumulado em 12 meses** (13522), **Dólar comercial (venda)** (1) e **Desemprego (PNAD Contínua)** (24369). Qualquer outra série do SGS funciona pelo código numérico.

### Exemplos de perguntas

- "Quantos municípios tem Roraima?"
- "Qual a população estimada de Boa Vista?"
- "Qual foi o IPCA de dezembro de 2024?"
- "Em quantos meses entre 2010 e 2024 o IPCA foi negativo?"
- "Qual era a cotação do dólar em 02/01/2025?"

## Limitações

- **Depende das APIs do IBGE e do BC estarem no ar.** O servidor não guarda cache (só a lista de estados, durante a sessão) e não tenta de novo quando uma chamada falha. A API do BC às vezes responde `HTTP 304` sem conteúdo; quando isso acontece, a ferramenta devolve erro e vale perguntar de novo.
- **A meta Selic vem com data de vigência, que pode estar no futuro.** O último valor da série 432 é datado até a próxima reunião do Copom (por exemplo, "13.75 em 27/01/2027" consultado em dezembro de 2026), e a ferramenta rotula esse valor como "hoje". O modelo pode estranhar a data e pedir para confirmar no site do BC.
- **`consultar_agregado_ibge` só trabalha com municípios, um por vez.** Não consulta estados, regiões ou o Brasil inteiro, e exige os códigos do agregado e da variável. O modelo conhece o exemplo da população; para outros indicadores, ele precisa saber o código no [SIDRA](https://sidra.ibge.gov.br).
- **Respostas grandes não são resumidas.** `listar_municipios` devolve a lista inteira (São Paulo tem 645 municípios), e uma série diária pedida para muitos anos (dólar desde 2010, por exemplo) devolve milhares de valores. Isso ocupa o contexto do modelo; prefira estados pequenos e períodos curtos quando possível.
- **Períodos longos viram várias consultas.** O BC limita cada consulta a 10 anos; a ferramenta divide o período em janelas e faz uma chamada por janela.
- **Só cinco séries têm nome no catálogo.** As demais exigem o código do SGS.
- **Datas sempre em `dd/mm/aaaa`.** Datas inexistentes (31/02) são recusadas antes de chamar a API.
- **Projeto independente**, sem vínculo com o IBGE ou o Banco Central. Os dados são os das APIs oficiais no momento da consulta e podem ser revisados pelas fontes.

## Desenvolvimento

```bash
git clone https://github.com/erikacarvalh0/mcp-dados-br.git
cd mcp-dados-br
npm install
npm run build   # compila src/ para dist/
```

Para testar o servidor com o [MCP Inspector](https://github.com/modelcontextprotocol/inspector):

```bash
npx @modelcontextprotocol/inspector npx tsx src/index.ts
```

Para usar a versão local no Claude Code em vez da publicada:

```bash
claude mcp add dados-br -- npx tsx /caminho/absoluto/para/mcp-dados-br/src/index.ts
```

### Estrutura

```
src/
  index.ts              # ponto de entrada (stdio)
  server.ts             # ferramentas
  catalogo_series.json  # nomes das séries do BC
test/                   # testes com gravações das APIs (nock)
eval/                   # mini eval com perguntas em português
```

### Testes

Os testes chamam as ferramentas por um cliente MCP em memória e usam respostas gravadas das APIs, guardadas em `test/__gravacoes__/`. Rodam sem internet e falham se alguma chamada não tiver gravação.

| Comando | O que faz |
|---|---|
| `npm test` | Roda com as gravações, sem rede. |
| `npm run test:gravar` | Grava o que faltar (teste novo). Precisa de internet. |
| `npm run test:regravar` | Apaga e regrava. Use `-- -t "Selic"` para regravar só alguns testes. |
| `npm run test:ao-vivo` | Roda contra as APIs reais, sem gravar. |

As gravações guardam só URL, status, `content-type` e corpo; cabeçalhos e chaves na URL são removidos ao gravar, e `test/gravacoes.test.ts` falha se encontrar algo com cara de segredo. No GitHub Actions, o workflow **Testes** roda só com gravações em todo push e PR, e o **APIs ao vivo** roda toda segunda contra as APIs reais para avisar quando uma resposta mudou.

### Eval

`npm run eval` faz as 10 perguntas de `eval/casos.json` a um modelo pelo Claude Code (`claude -p`), com só este MCP ligado, e confere se o número esperado aparece na resposta. A taxa de acerto de cada execução fica em `eval/historico.csv`. Precisa do Claude Code instalado e logado; o custo vai para a sua conta.

```bash
npm run eval                                        # Sonnet 5.5
npm run eval -- --modelo claude-haiku-5-5 --variante v1
```

Primeira execução, em 10/12/2026: **10 de 10** com Claude Sonnet 5.5. Com só 10 perguntas, o eval pega regressões grandes (uma descrição de ferramenta que confunde o modelo), não diferenças finas.

### Adicionar uma ferramenta

As ferramentas são registradas com `server.registerTool` em `src/server.ts`. Cada uma tem nome, descrição, um schema de entrada em [Zod](https://zod.dev) e uma função que devolve texto:

```ts
server.registerTool(
  "minha_ferramenta",
  {
    description: "O que a ferramenta faz",
    inputSchema: { parametro: z.string() },
  },
  async ({ parametro }) => ({
    content: [{ type: "text", text: `Resultado para ${parametro}` }],
  })
);
```

Escreva o teste em `test/ferramentas.test.ts` com `usarGravacao("nome-do-cenario")` e rode `npm run test:gravar`.

## Licença

[MIT](LICENSE)
