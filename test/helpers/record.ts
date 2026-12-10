import { existsSync } from "node:fs";
import path from "node:path";
import nock from "nock";
import { limparGravacao } from "./limpeza.js";

const modo = process.env.NOCK_BACK_MODE ?? "lockdown";

const pasta = path.join(import.meta.dirname, "..", "__gravacoes__");
nock.back.fixtures = pasta;
nock.back.setMode(modo as "lockdown");

export async function usarGravacao(nome: string): Promise<() => void> {
  const arquivo = path.join(pasta, `${nome}.json`);
  if (modo === "lockdown" && !existsSync(arquivo)) {
    throw new Error(
      `A gravação "${nome}" não existe. Rode "npm run test:gravar" e faça commit de ${arquivo}.`,
    );
  }
  const { nockDone, context } = await nock.back(`${nome}.json`, {
    afterRecord: limparGravacao,
  });
  return () => {
    nockDone();
    // Em replay, falha se alguma chamada gravada não foi feita.
    if (modo === "lockdown") context.assertScopesFinished();
  };
}