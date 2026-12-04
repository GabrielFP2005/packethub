import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { criarAmbienteDeTeste } from "./helpers/testApp.mjs";

const { app, request, tokenDe, encerrar } =
  await criarAmbienteDeTeste("packethub-docs-");
const { openapi } = await import("../dist/server/docs/openapi.js");
const token = await tokenDe("docs@example.com");

after(encerrar);

const metodosHttp = ["get", "post", "put", "patch", "delete"];

function operacoes() {
  const lista = [];
  for (const [caminho, item] of Object.entries(openapi.paths)) {
    for (const metodo of metodosHttp) {
      if (item[metodo]) lista.push({ caminho, metodo, operacao: item[metodo] });
    }
  }
  return lista;
}

describe("publicação", () => {
  it("GET /openapi.json devolve o documento", async () => {
    const { status, headers, body } = await request(app).get("/openapi.json");

    assert.equal(status, 200);
    assert.match(headers["content-type"], /application\/json/);
    assert.match(body.openapi, /^3\./);
    assert.equal(body.info.title, "PacketHub API");
    assert.deepEqual(body, JSON.parse(JSON.stringify(openapi)));
  });

  it("GET /docs/ serve o Swagger UI fora de produção", async () => {
    const { status, headers } = await request(app).get("/docs/");

    assert.equal(status, 200);
    assert.match(headers["content-type"], /text\/html/);
  });
});

describe("integridade do documento", () => {
  it("declara o esquema bearerAuth", () => {
    assert.equal(openapi.components.securitySchemes.bearerAuth.scheme, "bearer");
  });

  it("toda operação tem resumo, tag e ao menos uma resposta", () => {
    for (const { caminho, metodo, operacao } of operacoes()) {
      const nome = `${metodo.toUpperCase()} ${caminho}`;
      assert.ok(operacao.summary, `${nome} sem summary`);
      assert.ok(operacao.tags?.length, `${nome} sem tags`);
      assert.ok(Object.keys(operacao.responses).length > 0, `${nome} sem respostas`);
    }
  });

  it("toda operação protegida documenta o 401", () => {
    for (const { caminho, metodo, operacao } of operacoes()) {
      const publica = Array.isArray(operacao.security) && operacao.security.length === 0;
      if (publica) continue;
      assert.ok(
        operacao.responses["401"],
        `${metodo.toUpperCase()} ${caminho} não documenta o 401`,
      );
    }
  });

  it("apenas register e login são públicos", () => {
    const publicas = operacoes()
      .filter(({ operacao }) => Array.isArray(operacao.security) && operacao.security.length === 0)
      .map(({ caminho }) => caminho)
      .sort();

    assert.deepEqual(publicas, ["/auth/login", "/auth/register"]);
  });

  it("todos os $ref apontam para algo que existe", () => {
    const texto = JSON.stringify(openapi);
    const referencias = [...texto.matchAll(/"\$ref":"#\/components\/(\w+)\/(\w+)"/g)];

    assert.ok(referencias.length > 0);
    for (const [, secao, nome] of referencias) {
      assert.ok(openapi.components[secao]?.[nome], `$ref quebrado: ${secao}/${nome}`);
    }
  });
});

describe("contrato mínimo com a API real", () => {
  const rotasGet = operacoes().filter(
    ({ metodo, caminho }) => metodo === "get" && !caminho.includes("{"),
  );

  for (const { caminho } of rotasGet) {
    it(`GET ${caminho} documentado responde 200 com token`, async () => {
      const { status } = await request(app)
        .get(`/api${caminho}`)
        .set("Authorization", `Bearer ${token}`);

      assert.equal(status, 200);
    });
  }
});