import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { criarAmbienteDeTeste } from "./helpers/testApp.mjs";

const { app, request, database, tokenDe, encerrar } =
  await criarAmbienteDeTeste("packethub-security-");

after(encerrar);

const rotasProtegidas = [
  ["get", "/api/auth/me"],
  ["post", "/api/auth/logout"],
  ["get", "/api/packetRecords"],
  ["post", "/api/packetRecords"],
  ["get", "/api/packetRecords/1"],
  ["patch", "/api/packetRecords/1"],
  ["delete", "/api/packetRecords/1"],
  ["get", "/api/nodeRecords"],
  ["post", "/api/nodeRecords"],
  ["get", "/api/nodeRecords/1"],
  ["patch", "/api/nodeRecords/1"],
  ["delete", "/api/nodeRecords/1"],
  ["get", "/api/capture"],
  ["get", "/api/capture/options"],
  ["post", "/api/capture/start"],
  ["post", "/api/capture/stop"],
  ["get", "/api/layers"],
];

describe("rotas protegidas exigem token", () => {
  for (const [metodo, caminho] of rotasProtegidas) {
    it(`${metodo.toUpperCase()} ${caminho} responde 401 sem token`, async () => {
      const { status, body } = await request(app)[metodo](caminho);

      assert.equal(status, 401);
      assert.equal(body.error, "Autenticação necessária.");
    });
  }
});

describe("tokens inválidos são recusados", () => {
  const rota = "/api/nodeRecords";

  it("cabeçalho fora do formato Bearer", async () => {
    const { status, body } = await request(app)
      .get(rota)
      .set("Authorization", "Token abc");

    assert.equal(status, 401);
    assert.equal(body.error, "Autenticação necessária.");
  });

  it("token adulterado", async () => {
    const { status, body } = await request(app)
      .get(rota)
      .set("Authorization", "Bearer cabecalho.payload.assinatura-falsa");

    assert.equal(status, 401);
    assert.equal(body.error, "Token de autenticação inválido ou expirado.");
  });

  it("token assinado com outro segredo", async () => {
    const falso = jwt.sign({ email: "x@example.com", authVersion: 0 }, "outro-segredo".repeat(4), {
      algorithm: "HS256",
      expiresIn: "1h",
      issuer: "packethub",
      jwtid: randomUUID(),
      subject: randomUUID(),
    });

    const { status } = await request(app).get(rota).set("Authorization", `Bearer ${falso}`);

    assert.equal(status, 401);
  });

  it("token expirado", async () => {
    const expirado = jwt.sign(
      { email: "x@example.com", authVersion: 0 },
      process.env.JWT_SECRET,
      {
        algorithm: "HS256",
        expiresIn: -10,
        issuer: "packethub",
        jwtid: randomUUID(),
        subject: randomUUID(),
      },
    );

    const { status, body } = await request(app)
      .get(rota)
      .set("Authorization", `Bearer ${expirado}`);

    assert.equal(status, 401);
    assert.equal(body.error, "Token de autenticação inválido ou expirado.");
  });

  it("token válido de um usuário que não existe", async () => {
    const orfao = jwt.sign(
      { email: "x@example.com", authVersion: 0 },
      process.env.JWT_SECRET,
      {
        algorithm: "HS256",
        expiresIn: "1h",
        issuer: "packethub",
        jwtid: randomUUID(),
        subject: randomUUID(),
      },
    );

    const { status, body } = await request(app)
      .get(rota)
      .set("Authorization", `Bearer ${orfao}`);

    assert.equal(status, 401);
    assert.equal(body.error, "Token de autenticação revogado.");
  });

  it("token de uma sessão cujo authVersion mudou", async () => {
    const token = await tokenDe("versao@example.com");
    await database.user.update({
      where: { email: "versao@example.com" },
      data: { authVersion: { increment: 1 } },
    });

    const { status } = await request(app).get(rota).set("Authorization", `Bearer ${token}`);

    assert.equal(status, 401);
  });
});

describe("isolamento entre usuários", () => {
  it("não permite que outro usuário leia, edite ou exclua nós", async () => {
    const tokenA = await tokenDe("usuario-a@example.com");
    const tokenB = await tokenDe("usuario-b@example.com");
    const authA = { Authorization: `Bearer ${tokenA}` };
    const authB = { Authorization: `Bearer ${tokenB}` };

    const criado = await request(app).post("/api/nodeRecords").set(authA).send({
      host: "srv-a", ip: "192.0.2.100", service: "HTTP",
      latency: "1 ms", load: "5%", status: "Operacional",
    });
    assert.equal(criado.status, 201);

    assert.equal((await request(app).get(`/api/nodeRecords/${criado.body.id}`).set(authB)).status, 404);
    assert.equal((await request(app).patch(`/api/nodeRecords/${criado.body.id}`).set(authB).send({ host: "invadido" })).status, 404);
    assert.equal((await request(app).delete(`/api/nodeRecords/${criado.body.id}`).set(authB)).status, 404);
  });

  it("não permite que outro usuário leia, edite ou exclua pacotes", async () => {
    const tokenA = await tokenDe("pacote-a@example.com");
    const tokenB = await tokenDe("pacote-b@example.com");
    const authA = { Authorization: `Bearer ${tokenA}` };
    const authB = { Authorization: `Bearer ${tokenB}` };

    const criado = await request(app).post("/api/packetRecords").set(authA).send({
      time: "12:00:00.000", src: "192.0.2.1", dst: "192.0.2.2",
      protocol: "UDP", info: "isolamento", size: "64 B",
    });
    assert.equal(criado.status, 201);

    assert.equal((await request(app).get(`/api/packetRecords/${criado.body.id}`).set(authB)).status, 404);
    assert.equal((await request(app).patch(`/api/packetRecords/${criado.body.id}`).set(authB).send({ info: "invadido" })).status, 404);
    assert.equal((await request(app).delete(`/api/packetRecords/${criado.body.id}`).set(authB)).status, 404);
  });
});

describe("arquivos estáticos", () => {
  it("serve as páginas HTML", async () => {
    const { status, headers } = await request(app).get("/login.html");

    assert.equal(status, 200);
    assert.match(headers["content-type"], /text\/html/);
  });

  it("registra uma visita a cada carregamento de página HTML (GET)", async () => {
    const antes = await database.accessLog.count();

    await request(app).get("/login.html");

    assert.equal(await database.accessLog.count(), antes + 1);
  });

  it("não registra visita em HEAD", async () => {
    const antes = await database.accessLog.count();

    const { status } = await request(app).head("/login.html");

    assert.equal(status, 200);
    assert.equal(await database.accessLog.count(), antes);
  });

  it("serve o CSS da raiz do projeto", async () => {
    const { status, headers } = await request(app).get("/styles.css");

    assert.equal(status, 200);
    assert.match(headers["content-type"], /text\/css/);
  });

  it("serve apenas o JavaScript compilado do cliente", async () => {
    const { status, headers } = await request(app).get(
      "/dist/client/controllers/authController.js",
    );

    assert.equal(status, 200);
    assert.match(headers["content-type"], /javascript/);
  });

  it("mantém os atalhos /app.js e /auth.js", async () => {
    assert.equal((await request(app).get("/app.js")).status, 200);
    assert.equal((await request(app).get("/auth.js")).status, 200);
  });

  // Se algum destes passar a responder 200, código do servidor ou segredos
  // estão sendo expostos pela web.
  for (const caminho of [
    "/dist/server/app.js",
    "/dist/server/infrastructure/authentication.js",
    "/package.json",
    "/.env",
    "/prisma/schema.prisma",
    "/src/server/server.ts",
  ]) {
    it(`não expõe ${caminho}`, async () => {
      const { status } = await request(app).get(caminho);

      assert.equal(status, 404);
    });
  }

  it("responde 404 para página inexistente", async () => {
    const { status, text } = await request(app).get("/nao-existe.html");

    assert.equal(status, 404);
    assert.equal(text, "Not found");
  });

  it("recusa métodos diferentes de GET e HEAD com 405", async () => {
    const { status, headers } = await request(app).post("/login.html");

    assert.equal(status, 405);
    assert.equal(headers.allow, "GET, HEAD");
  });
});