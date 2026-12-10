import { existsSync } from "node:fs";
import path from "node:path";
import nock, { type Definition } from "nock";

type Modo = "lockdown" | "record" | "update" | "wild" | "dryrun";

// lockdown (padrão): só usa as gravações e bloqueia qualquer chamada de rede.
// record: usa o que já está gravado e grava o que faltar.
// update: apaga e regrava as gravações dos testes que rodarem.
// wild: chama as APIs de verdade e não grava nada.
const modo = (process.env.NOCK_BACK_MODE ?? "lockdown") as Modo;

nock.back.fixtures = path.join(import.meta.dirname, "..", "__gravacoes__");
nock.back.setMode(modo);

// Cabeçalhos de resposta que valem a pena guardar. O resto (cookies, ids de
// requisição, datas) só gera ruído no diff ou pode carregar dados sensíveis.
const CABECALHOS_MANTIDOS = new Set(["content-type"]);

// Padrões que nunca podem chegar a uma gravação, mesmo que uma API passe a
// exigir chave no futuro.
const SEGREDOS = [
  /sk-ant-[A-Za-z0-9_-]{10,}/g,
  /sk-[A-Za-z0-9_-]{20,}/g,
  /Bearer\s+[A-Za-z0-9._~+/-]+=*/g,
  /([?&](?:api_?key|token|access_token|key)=)[^&]+/gi,
];

function limpar(texto: string): string {
  return SEGREDOS.reduce(
    (t, re) => t.replace(re, (m, prefixo) => (typeof prefixo === "string" ? `${prefixo}REDACTED` : "REDACTED")),
    texto,
  );
}

export function limparGravacao(defs: Definition[]): Definition[] {
  return defs.map((d) => {
    const cabecalhos = Object.fromEntries(
      Object.entries((d.rawHeaders ?? {}) as Record<string, string>).filter(([k]) =>
        CABECALHOS_MANTIDOS.has(k.toLowerCase()),
      ),
    );
    const limpo = { ...d, path: limpar(d.path), rawHeaders: cabecalhos };
    delete (limpo as { reqheaders?: unknown }).reqheaders;
    return limpo;
  });
}

/**
 * Liga a gravação `nome` (arquivo em test/__gravacoes__/<nome>.json) e devolve
 * uma função para encerrar. Em lockdown, encerrar também confere que todas as
 * chamadas gravadas foram feitas.
 */
export async function usarGravacao(nome: string): Promise<() => void> {
  const arquivo = path.join(nock.back.fixtures, `${nome}.json`);
  if (modo === "lockdown" && !existsSync(arquivo)) {
    throw new Error(
      `A gravação "${nome}" não existe. Rode "npm run test:gravar" com acesso à internet e faça commit de ${path.relative(process.cwd(), arquivo)}.`,
    );
  }
  const { nockDone, context } = await nock.back(`${nome}.json`, {
    afterRecord: limparGravacao,
  });
  return () => {
    nockDone();
    if (modo === "lockdown") context.assertScopesFinished();
  };
}
