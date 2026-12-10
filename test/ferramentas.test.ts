import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { conectar, textoDe } from "./helpers/cliente.js";
import { usarGravacao } from "./helpers/gravacao.js";

let client: Client;
let encerrarGravacao: (() => void) | undefined;

beforeEach(async () => {
  client = await conectar();
});

afterEach(async () => {
  encerrarGravacao?.();
  encerrarGravacao = undefined;
  await client.close();
});

describe("buscar_serie_bcb", () => {
  test("retorna o valor mais recente da Selic meta", async () => {
    encerrarGravacao = await usarGravacao("bcb-selic-ultimo");

    const r = await client.callTool({ name: "buscar_serie_bcb", arguments: { serie: "Selic meta" } });

    expect(r.isError).toBe(false);
    expect(textoDe(r)).toMatch(/^1 para hoje: [\d.]+ em \d{2}\/\d{2}\/\d{4}$/);
  });

  test("divide períodos maiores que 10 anos em duas consultas", async () => {
    encerrarGravacao = await usarGravacao("bcb-ipca-2010-2024");

    const r = await client.callTool({
      name: "buscar_serie_bcb",
      arguments: { serie: "433", data_inicial: "01/01/2010", data_final: "31/12/2024" },
    });

    expect(r.isError).toBe(false);
    expect(textoDe(r)).toMatch(/^180 para de 01\/01\/2010 a 31\/12\/2024:/);
  });

  test("recusa data inexistente sem chamar a API", async () => {
    const r = await client.callTool({
      name: "buscar_serie_bcb",
      arguments: { serie: "Selic meta", data_inicial: "31/02/2024", data_final: "01/03/2024" },
    });

    expect(r.isError).toBe(true);
    expect(textoDe(r)).toBe("A data 31/02/2024 não existe.");
  });
});

describe("listar_municipios", () => {
  test("lista os municípios de Roraima", async () => {
    encerrarGravacao = await usarGravacao("ibge-municipios-rr");

    const r = await client.callTool({ name: "listar_municipios", arguments: { uf: "rr" } });

    expect(r.isError).toBeFalsy();
    expect(textoDe(r)).toMatch(/^15 municípios em Roraima:\n/);
    expect(textoDe(r)).toContain("Boa Vista (id: 1400100)");
  });

  test("avisa quando a UF não existe", async () => {
    encerrarGravacao = await usarGravacao("ibge-estados");

    const r = await client.callTool({ name: "listar_municipios", arguments: { uf: "XX" } });

    expect(r.isError).toBe(true);
    expect(textoDe(r)).toMatch(/^UF "XX" não existe\. Siglas válidas: .*RR.*\.$/);
  });
});

describe("consultar_agregado_ibge", () => {
  test("retorna a população estimada de Boa Vista", async () => {
    encerrarGravacao = await usarGravacao("ibge-populacao-boa-vista");

    const r = await client.callTool({
      name: "consultar_agregado_ibge",
      arguments: { agregado: 6579, variavel: 9324, id_municipio: 1400100, periodo: "-1" },
    });

    expect(r.isError).toBeFalsy();
    expect(textoDe(r)).toMatch(/^1 resultado\(s\):\nPopulação residente estimada \(Boa Vista - RR\): \d{4}: \d+ Pessoas$/);
  });
});
