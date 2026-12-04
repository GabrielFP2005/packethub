import assert from "node:assert/strict";
import { after, it } from "node:test";
import { criarAmbienteDeTeste } from "./helpers/testApp.mjs";

// NODE_ENV precisa ser definido ANTES de importar o app: o docsRouter decide
// na importação se monta o Swagger UI. Por isso este teste fica em um arquivo
// próprio (o node --test roda cada arquivo em um processo separado).
process.env.NODE_ENV = "production";

const { app, request, encerrar } = await criarAmbienteDeTeste("packethub-docs-prod-");

after(encerrar);

it("em produção, /docs responde 404", async () => {
  const { status } = await request(app).get("/docs/");

  assert.equal(status, 404);
});

it("em produção, /openapi.json continua disponível", async () => {
  const { status, body } = await request(app).get("/openapi.json");

  assert.equal(status, 200);
  assert.ok(body.paths);
});