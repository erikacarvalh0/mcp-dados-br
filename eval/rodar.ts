// Mini eval do MCP dados-br: roda cada pergunta de eval/casos.json no Claude Code
// headless (claude -p), com só o MCP deste repositório ligado, e corrige a resposta.
//
//   npm run eval                       # Sonnet 5.5, 1 repetição
//   npm run eval -- --modelo claude-haiku-5-5 --variante v1 --reps 2
//
// Saída: .claude/hillclimb/mcp-dados-br/<variante>/{results.jsonl,errors.jsonl,traces/}
// e uma linha por execução em eval/historico.csv com a taxa de acerto.

import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { corrigirNumero, corrigirRecusa, type Esperado, type Nota } from "./corrigir.js";

const { values: args } = parseArgs({
  options: {
    modelo: { type: "string", default: "claude-sonnet-5-5" },
    variante: { type: "string", default: "baseline" },
    reps: { type: "string", default: "1" },
    "timeout-s": { type: "string", default: "180" },
    paralelo: { type: "string", default: "3" },
    so: { type: "string" }, // roda só os casos cujo id contém este texto
  },
});

if (!/^(baseline|v\d+)$/.test(args.variante!)) {
  throw new Error(`--variante deve ser "baseline" ou v1, v2...; recebi "${args.variante}".`);
}

const RAIZ = path.resolve(import.meta.dirname, "..");
const PASTA = path.join(RAIZ, ".claude", "hillclimb", "mcp-dados-br");
const SAIDA = path.join(PASTA, args.variante!);
const REPS = Number(args.reps);
const TIMEOUT_MS = Number(args["timeout-s"]) * 1000;

type Caso = { id: string; tags: string[]; pergunta: string; esperado: Esperado };
const casos: Caso[] = JSON.parse(readFileSync(path.join(import.meta.dirname, "casos.json"), "utf8"))
  .filter((c: Caso) => !args.so || c.id.includes(args.so));

// ---------- valores "ao vivo": o esperado é buscado na fonte na hora da execução ----------

async function getJson(url: string): Promise<unknown> {
  for (let tentativa = 1; ; tentativa++) {
    // O BC às vezes responde 304 sem corpo mesmo sem cabeçalho condicional.
    const res = await fetch(url, { headers: { "cache-control": "no-cache" } });
    const texto = await res.text();
    if (res.ok && texto.trim()) return JSON.parse(texto);
    if (tentativa >= 4) throw new Error(`${url} respondeu HTTP ${res.status} com corpo "${texto.slice(0, 80)}"`);
    await new Promise((r) => setTimeout(r, 1000 * tentativa + Math.random() * 500));
  }
}

const AO_VIVO: Record<string, () => Promise<string>> = {
  async selic_atual() {
    const base = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados";
    try {
      const [ultimo] = (await getJson(`${base}/ultimos/1?formato=json`)) as { valor: string }[];
      return ultimo.valor;
    } catch {
      // Alternativa: os últimos 400 dias, e fica o valor mais recente.
      const fmt = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "UTC" });
      const hoje = new Date();
      const serie = (await getJson(
        `${base}?formato=json&dataInicial=${fmt(new Date(hoje.getTime() - 400 * 864e5))}&dataFinal=${fmt(hoje)}`,
      )) as { valor: string }[];
      return serie.at(-1)!.valor;
    }
  },
  async populacao_boa_vista() {
    const [agregado] = (await getJson(
      "https://servicodados.ibge.gov.br/api/v3/agregados/6579/periodos/-1/variaveis/9324?localidades=N6[1400100]",
    )) as { resultados: { series: { serie: Record<string, string> }[] }[] }[];
    return Object.values(agregado.resultados[0].series[0].serie)[0];
  },
};

async function resolverEsperado(e: Esperado): Promise<string | { recusa: string }> {
  if (typeof e === "string" || "recusa" in e) return e;
  const f = AO_VIVO[e.ao_vivo];
  if (!f) throw new Error(`Valor ao vivo desconhecido: ${e.ao_vivo}`);
  return f();
}

// ---------- chamada ao claude -p ----------

const pastaTmp = mkdtempSync(path.join(tmpdir(), "eval-dados-br-"));
const mcpConfig = path.join(pastaTmp, "mcp.json");
writeFileSync(
  mcpConfig,
  JSON.stringify({
    mcpServers: { "dados-br": { command: "npx", args: ["tsx", path.join(RAIZ, "src", "index.ts")] } },
  }),
);
// cwd vazio: nenhum CLAUDE.md nem configuração de projeto entra na conversa.
const cwdVazio = mkdtempSync(path.join(tmpdir(), "eval-cwd-"));

type Evento = Record<string, any>;

function rodarClaude(pergunta: string): Promise<{ eventos: Evento[]; latencia: number }> {
  const inicio = Date.now();
  return new Promise((resolve, reject) => {
    const filho = spawn(
      "claude",
      [
        "-p", pergunta,
        "--model", args.modelo!,
        "--output-format", "stream-json", "--verbose",
        "--mcp-config", mcpConfig, "--strict-mcp-config",
        "--tools", "",
        "--allowedTools", "mcp__dados-br",
        "--setting-sources", "",
        "--no-session-persistence",
      ],
      { cwd: cwdVazio, stdio: ["ignore", "pipe", "pipe"] },
    );
    let saida = "";
    let erro = "";
    filho.stdout.on("data", (d) => (saida += d));
    filho.stderr.on("data", (d) => (erro += d));
    // Teto de tempo por caso, independente de o processo continuar emitindo saída.
    const relogio = setTimeout(() => {
      filho.kill("SIGKILL");
      reject(Object.assign(new Error(`passou de ${TIMEOUT_MS / 1000}s`), { classe: "timeout" }));
    }, TIMEOUT_MS);
    filho.on("close", (codigo) => {
      clearTimeout(relogio);
      const eventos = saida.split("\n").filter(Boolean).map((l) => JSON.parse(l) as Evento);
      if (codigo !== 0 && !eventos.some((e) => e.type === "result")) {
        reject(Object.assign(new Error(`claude saiu com código ${codigo}: ${erro.slice(0, 300)}`), { classe: "harness" }));
        return;
      }
      resolve({ eventos, latencia: (Date.now() - inicio) / 1000 });
    });
  });
}

// ---------- um caso ----------

type Linha = Record<string, unknown>;

function jaFeitos(): Set<string> {
  const arq = path.join(SAIDA, "results.jsonl");
  if (!existsSync(arq)) return new Set();
  return new Set(
    readFileSync(arq, "utf8").split("\n").filter(Boolean)
      .map((l) => JSON.parse(l))
      .map((r) => `${r.prompt_id}#${r.rep}`),
  );
}

async function rodarCaso(caso: Caso, rep: number): Promise<Linha | null> {
  let esperado: Awaited<ReturnType<typeof resolverEsperado>>;
  try {
    esperado = await resolverEsperado(caso.esperado);
  } catch (e: any) {
    appendFileSync(
      path.join(SAIDA, "errors.jsonl"),
      JSON.stringify({ prompt_id: caso.id, rep, classe: "esperado-ao-vivo", erro: String(e.message) }) + "\n",
    );
    return null;
  }
  let resultado: Awaited<ReturnType<typeof rodarClaude>>;
  try {
    resultado = await rodarClaude(caso.pergunta);
  } catch (e: any) {
    appendFileSync(
      path.join(SAIDA, "errors.jsonl"),
      JSON.stringify({ prompt_id: caso.id, rep, classe: e.classe ?? "harness", erro: String(e.message) }) + "\n",
    );
    return null;
  }

  const { eventos, latencia } = resultado;
  const init = eventos.find((e) => e.type === "system" && e.subtype === "init");
  const fim = eventos.find((e) => e.type === "result");
  if (!fim) throw new Error(`Sem evento result para ${caso.id}`);

  // O modelo servido tem de ser o pedido: uma troca silenciosa invalida a comparação.
  const modelos = Object.keys(fim.modelUsage ?? {});
  if (init?.model !== args.modelo || modelos.some((m) => m !== args.modelo)) {
    appendFileSync(
      path.join(SAIDA, "errors.jsonl"),
      JSON.stringify({ prompt_id: caso.id, rep, classe: "modelo-trocado", pedido: args.modelo, servido: modelos }) + "\n",
    );
    return null;
  }
  if (!init.mcp_servers?.some((s: Evento) => s.name === "dados-br" && s.status === "connected")) {
    throw new Error("O MCP dados-br não conectou; confira src/index.ts.");
  }

  // Transcrição no formato do report: system, user, tool_call, tool_result, assistant.
  const trace: Linha[] = [{ role: "user", content: caso.pergunta }];
  let chamadas = 0;
  for (const e of eventos) {
    if (e.type !== "assistant" && e.type !== "user") continue;
    for (const b of e.message.content ?? []) {
      if (b.type === "tool_use") {
        chamadas++;
        trace.push({ role: "tool_call", name: b.name, content: JSON.stringify(b.input, null, 2) });
      } else if (b.type === "tool_result") {
        const c = Array.isArray(b.content) ? b.content.map((x: Evento) => x.text ?? "").join("\n") : String(b.content);
        trace.push({ role: "tool_result", content: c });
      } else if (b.type === "text" && e.type === "assistant") {
        trace.push({ role: "assistant", content: b.text });
      }
    }
  }
  writeFileSync(path.join(SAIDA, "traces", `${caso.id}_rep${rep}.json`), JSON.stringify(trace, null, 2));

  const resposta: string = fim.result ?? "";
  const recusaDoModelo = fim.stop_reason === "refusal";
  const truncado = fim.stop_reason === "max_tokens";
  const nota: Nota = recusaDoModelo
    ? { acertou: false, explicacao: "o modelo recusou (stop_reason refusal)" }
    : typeof esperado === "string"
      ? corrigirNumero(resposta, esperado)
      : corrigirRecusa(resposta);

  return {
    prompt_id: caso.id,
    rep,
    prompt: caso.pergunta,
    tags: caso.tags,
    expected: typeof esperado === "string" ? esperado : `recusa: ${esperado.recusa}`,
    response: resposta,
    status: truncado ? "truncated" : "ok",
    stop_reason: fim.stop_reason,
    grade: { acerto: nota.acertou ? 1 : 0 },
    explanation: { acerto: nota.explicacao },
    model: init.model,
    usage: {
      input_tokens: fim.usage.input_tokens,
      output_tokens: fim.usage.output_tokens,
      cache_read_input_tokens: fim.usage.cache_read_input_tokens,
      cache_creation_input_tokens: fim.usage.cache_creation_input_tokens,
    },
    tool_calls: chamadas,
    latency_s: Number(latencia.toFixed(1)),
    num_turns: fim.num_turns,
    meta: { custo_informado_usd: fim.total_cost_usd },
  };
}

// ---------- execução ----------

mkdirSync(path.join(SAIDA, "traces"), { recursive: true });
const estado = path.join(PASTA, "_state.json");
if (!existsSync(estado)) {
  writeFileSync(
    estado,
    JSON.stringify(
      {
        metrics: [{ id: "acerto", label: "Acerto", kind: "binary" }],
        perf_fields: ["latency_s", "tool_calls", "num_turns"],
      },
      null,
      2,
    ),
  );
}

const feitos = jaFeitos();
const fila = casos.flatMap((c) =>
  Array.from({ length: REPS }, (_, rep) => ({ c, rep })).filter(({ c, rep }) => !feitos.has(`${c.id}#${rep}`)),
);

const linhas: Linha[] = [];
let erros = 0;
const inicio = Date.now();

async function trabalhador() {
  for (let item = fila.shift(); item; item = fila.shift()) {
    const linha = await rodarCaso(item.c, item.rep);
    if (!linha) {
      erros++;
      console.log(`  ✗ ${item.c.id} (rep ${item.rep}): erro de execução, veja errors.jsonl`);
      continue;
    }
    appendFileSync(path.join(SAIDA, "results.jsonl"), JSON.stringify(linha) + "\n");
    linhas.push(linha);
    const ok = (linha.grade as { acerto: number }).acerto === 1;
    console.log(`  ${ok ? "✓" : "✗"} ${item.c.id} (rep ${item.rep}): ${(linha.explanation as { acerto: string }).acerto}`);
  }
}

console.log(`Rodando ${fila.length} caso(s) com ${args.modelo} → ${path.relative(RAIZ, SAIDA)}`);
await Promise.all(Array.from({ length: Number(args.paralelo) }, trabalhador));

// Taxa de acerto sobre todas as linhas "ok" da variante (inclui as de execuções retomadas).
const todas: Linha[] = readFileSync(path.join(SAIDA, "results.jsonl"), "utf8")
  .split("\n").filter(Boolean).map((l) => JSON.parse(l));
const validas = todas.filter((l) => l.status === "ok");
const acertos = validas.filter((l) => (l.grade as { acerto: number }).acerto === 1).length;
const n = validas.length;
const taxa = n ? acertos / n : 0;
// Intervalo de Wilson a 95%: com 10 casos, a incerteza é grande e precisa aparecer.
const z = 1.96;
const centro = (taxa + (z * z) / (2 * n)) / (1 + (z * z) / n);
const margem = (z * Math.sqrt((taxa * (1 - taxa)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
const custo = todas.reduce((s, l) => s + Number((l.meta as { custo_informado_usd?: number })?.custo_informado_usd ?? 0), 0);

console.log(
  `\nTaxa de acerto: ${acertos}/${n} = ${(taxa * 100).toFixed(0)}% ` +
    `(IC 95%: ${(Math.max(0, centro - margem) * 100).toFixed(0)}–${(Math.min(1, centro + margem) * 100).toFixed(0)}%)` +
    `${erros ? `, ${erros} erro(s) de execução` : ""}. ` +
    `Custo informado pelo Claude Code: US$ ${custo.toFixed(3)}. Tempo: ${((Date.now() - inicio) / 1000).toFixed(0)} s.`,
);

const historico = path.join(import.meta.dirname, "historico.csv");
if (!existsSync(historico)) {
  writeFileSync(historico, "data,variante,modelo,acertos,casos,taxa,erros,custo_usd,falhas\n");
}
const falhas = validas
  .filter((l) => (l.grade as { acerto: number }).acerto !== 1)
  .map((l) => `${l.prompt_id}#${l.rep}`)
  .join(" ");
appendFileSync(
  historico,
  [new Date().toISOString(), args.variante, args.modelo, acertos, n, taxa.toFixed(2), erros, custo.toFixed(4), falhas].join(",") + "\n",
);
