import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { limpar, limparGravacao } from "./helpers/limpeza.js";

// Rede de segurança: falha se uma gravação (editada à mão ou com um padrão que
// a limpeza não pegou) contiver algo com cara de segredo.

const pasta = path.join(import.meta.dirname, "__gravacoes__");
const arquivos = readdirSync(pasta).filter((f) => f.endsWith(".json"));

const PROIBIDOS: [string, RegExp][] = [
  ["chave da Anthropic", /sk-ant-/],
  ["token Bearer", /Bearer\s/i],
  ["cabeçalho authorization", /authorization/i],
  ["cabeçalho x-api-key", /x-api-key/i],
  ["cabeçalho set-cookie", /set-cookie/i],
  ["chave na URL", /[?&](?:api_?key|token|access_token|key)=(?!REDACTED)/i],
];

describe("gravações sem segredos", () => {
  test("existe ao menos uma gravação", () => {
    expect(arquivos.length).toBeGreaterThan(0);
  });

  test.each(arquivos)("%s", (arquivo) => {
    const conteudo = readFileSync(path.join(pasta, arquivo), "utf8");
    for (const [nome, re] of PROIBIDOS) {
      expect(conteudo, `${arquivo} contém ${nome}`).not.toMatch(re);
    }
  });
});

test("a limpeza troca chaves na URL e descarta cabeçalhos além do content-type", () => {
  const [d] = limparGravacao([
    {
      scope: "https://api.exemplo.com:443",
      path: "/dados?api_key=abc123&formato=json",
      reqheaders: { authorization: "Bearer xyz" },
      rawHeaders: ["Content-Type", "application/json", "Set-Cookie", "sessao=1", "Date", "hoje"],
    },
  ]);
  expect(d.path).toBe("/dados?api_key=REDACTED&formato=json");
  expect(d.rawHeaders).toEqual({ "Content-Type": "application/json" });
  expect(d).not.toHaveProperty("reqheaders");
  expect(limpar("Authorization: Bearer abc.def")).toBe("Authorization: REDACTED");
});
