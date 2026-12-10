import type nock from "nock";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";

type Definition = nock.Definition;

const CABECALHOS_MANTIDOS = new Set(["content-type"]);

export const SEGREDOS = [
  /sk-ant-[A-Za-z0-9_-]{10,}/g,
  /sk-[A-Za-z0-9_-]{20,}/g,
  /Bearer\s+[A-Za-z0-9._~+/-]+=*/g,
  /([?&](?:api_?key|token|access_token|key)=)[^&]+/gi,
];

export function limpar(texto: string): string {
  return SEGREDOS.reduce(
    (t, re) =>
      t.replace(re, (m, prefixo) => (typeof prefixo === "string" ? `${prefixo}REDACTED` : "REDACTED")),
    texto,
  );
}

function cabecalhosComoPares(raw: unknown): [string, string][] {
  if (Array.isArray(raw)) {
    const pares: [string, string][] = [];
    for (let i = 0; i + 1 < raw.length; i += 2) pares.push([String(raw[i]), String(raw[i + 1])]);
    return pares;
  }
  return Object.entries((raw ?? {}) as Record<string, string>);
}

function descomprimir(d: Definition, encoding: string | undefined): Pick<Definition, "response" | "responseIsBinary"> {
  if (!encoding || !Array.isArray(d.response)) return { response: d.response, responseIsBinary: d.responseIsBinary };
  const bruto = Buffer.from((d.response as string[]).join(""), "hex");
  const texto = (
    encoding === "gzip" ? gunzipSync(bruto)
    : encoding === "br" ? brotliDecompressSync(bruto)
    : encoding === "deflate" ? inflateSync(bruto)
    : bruto
  ).toString("utf8");
  try {
    return { response: JSON.parse(texto), responseIsBinary: false };
  } catch {
    return { response: texto, responseIsBinary: false };
  }
}

export function limparGravacao(defs: Definition[]): Definition[] {
  return defs.map((d) => {
    const pares = cabecalhosComoPares(d.rawHeaders);
    const encoding = pares.find(([k]) => k.toLowerCase() === "content-encoding")?.[1].toLowerCase();
    const cabecalhos = Object.fromEntries(pares.filter(([k]) => CABECALHOS_MANTIDOS.has(k.toLowerCase())));
    const limpo = {
      ...d,
      ...descomprimir(d, encoding),
      path: typeof d.path === "string" ? limpar(d.path) : d.path,
      rawHeaders: cabecalhos,
    };
    delete (limpo as { reqheaders?: unknown }).reqheaders;
    delete (limpo as { headers?: unknown }).headers;
    return limpo;
  });
}
