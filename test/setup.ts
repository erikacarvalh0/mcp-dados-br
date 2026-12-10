import nock from "nock";
import { afterEach } from "vitest";
import "./helpers/gravacao.js";

// Fora do modo de gravação, nenhum teste pode sair para a internet.
if ((process.env.NOCK_BACK_MODE ?? "lockdown") === "lockdown") {
  nock.disableNetConnect();
  // Sem isso, a chamada bloqueada vira só um isError genérico da ferramenta.
  nock.emitter.on("no match", (req: { method?: string; url?: string }) => {
    console.error(`[gravações] chamada sem gravação: ${req.method} ${req.url}`);
  });
}

afterEach(() => {
  nock.cleanAll();
});
