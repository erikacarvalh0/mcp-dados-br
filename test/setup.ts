// test/setup.ts
import nock from "nock";
import { afterEach } from "vitest";
import "./helpers/record.js";

if ((process.env.NOCK_BACK_MODE ?? "lockdown") === "lockdown") {
  nock.disableNetConnect();
  nock.emitter.on("no match", (req: { method?: string; url?: string }) => {
    console.error(`[gravações] chamada sem gravação: ${req.method} ${req.url}`);
  });
}

afterEach(() => {
  nock.cleanAll();
});