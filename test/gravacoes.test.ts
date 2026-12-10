import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Definition } from "nock";
import { describe, expect, test } from "vitest";
import { limparGravacao } from "./helpers/gravacao.js";

const PASTA = path.join(import.meta.dirname, "__gravacoes__");

describe("limparGravacao", () => {
  test("mantém só o content-type e tira chaves da URL", () => {
    const [d] = limparGravacao([
      {
        scope: "https://api.exemplo.com:443",
        method: "GET",
        path: "/v1/dados?api_key=abc123&formato=json",
        status: 200,
        response: [],
        rawHeaders: { "content-type": "application/json", "set-cookie": "sessao=xyz", date: "hoje" },
        reqheaders: { authorization: "Bearer abc.def" },
      } as Definition,
    ]);

    expect(d.path).toBe("/v1/dados?api_key=REDACTED&formato=json");
    expect(d.rawHeaders).toEqual({ "content-type": "application/json" });
    expect(d).not.toHaveProperty("reqheaders");
  });
});

// Rede de segurança: falha o CI se alguma gravação commitada tiver cara de segredo.
describe("gravações commitadas", () => {
  const arquivos = readdirSync(PASTA).filter((f) => f.endsWith(".json"));

  test.each(arquivos)("%s não contém segredos", (arquivo) => {
    const texto = readFileSync(path.join(PASTA, arquivo), "utf8");
    expect(texto).not.toMatch(/sk-ant-|sk-[A-Za-z0-9]{20,}|Bearer\s|set-cookie|authorization|x-api-key/i);
    expect(texto).not.toMatch(/[?&](api_?key|token|access_token|key)=(?!REDACTED)/i);
  });
});
