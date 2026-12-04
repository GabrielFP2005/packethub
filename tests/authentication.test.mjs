import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { criarAmbienteDeTeste } from "./helpers/testApp.mjs";

const { app, request, database, encerrar } =
  await criarAmbienteDeTeste("packethub-auth-");
const senha = "senha-secreta-42";

after(encerrar);

describe("POST /api/auth/register", () => {
  before(async () => {
    await request(app)
      .post("/api/auth/register")
      .send({ email: "ana@example.com", password: senha });
  });

  it("cria a conta, devolve token e guarda só o hash da senha", async () => {
    const { status, body } = await request(app)
      .post("/api/auth/register")
      .send({ email: "nova@example.com", password: senha });

    assert.equal(status, 201);
    assert.equal(body.user.email, "nova@example.com");
    assert.ok(body.token);

    // O que mais importa neste teste: a senha não pode voltar na resposta.
    const texto = JSON.stringify(body);
    assert.equal(texto.includes(senha), false);
    assert.equal(texto.includes("scrypt$"), false);
    assert.equal("password" in body.user, false);
    assert.equal("passwordHash" in body.user, false);

    const usuario = await database.user.findUniqueOrThrow({
      where: { email: "nova@example.com" },
    });
    assert.match(usuario.passwordHash, /^scrypt\$/);
    assert.equal(usuario.passwordHash.includes(senha), false);
  });

  it("normaliza o e-mail para minúsculas", async () => {
    const { status, body } = await request(app)
      .post("/api/auth/register")
      .send({ email: "  Maria@Example.COM ", password: senha });

    assert.equal(status, 201);
    assert.equal(body.user.email, "maria@example.com");
  });

  it("recusa e-mail repetido com 409, ignorando maiúsculas", async () => {
    const { status, body } = await request(app)
      .post("/api/auth/register")
      .send({ email: "ANA@example.com", password: senha });

    assert.equal(status, 409);
    assert.equal(body.error, "Já existe uma conta com este e-mail.");
  });

  it("recusa senha curta com 400", async () => {
    const { status, body } = await request(app)
      .post("/api/auth/register")
      .send({ email: "curta@example.com", password: "123" });

    assert.equal(status, 400);
    assert.equal(body.error, "A senha deve ter entre 8 e 128 caracteres.");
  });

  it("recusa e-mail inválido com 400", async () => {
    const { status, body } = await request(app)
      .post("/api/auth/register")
      .send({ email: "isso-nao-e-email", password: senha });

    assert.equal(status, 400);
    assert.equal(body.error, "Informe um e-mail válido.");
  });

  it("recusa campo não declarado no corpo", async () => {
    const { status, body } = await request(app)
      .post("/api/auth/register")
      .send({ email: "extra@example.com", password: senha, admin: true });

    assert.equal(status, 400);
    assert.equal(body.error, "Campo não permitido: admin.");
  });

  it("recusa corpo sem campo obrigatório", async () => {
    const { status, body } = await request(app)
      .post("/api/auth/register")
      .send({ email: "sem-senha@example.com" });

    assert.equal(status, 400);
    assert.equal(body.error, "O campo password é obrigatório.");
  });

  it("recusa JSON malformado com 400", async () => {
    const { status, body } = await request(app)
      .post("/api/auth/register")
      .set("Content-Type", "application/json")
      .send("{");

    assert.equal(status, 400);
    assert.equal(body.error, "O corpo da requisição deve ser um JSON válido.");
  });
});

describe("POST /api/auth/login", () => {
  before(async () => {
    await request(app)
      .post("/api/auth/register")
      .send({ email: "bruno@example.com", password: senha });
  });

  it("autentica com a senha correta (e-mail sem diferenciar maiúsculas)", async () => {
    const { status, body } = await request(app)
      .post("/api/auth/login")
      .send({ email: "BRUNO@example.com", password: senha });

    assert.equal(status, 200);
    assert.equal(body.user.email, "bruno@example.com");
    assert.equal(body.token.split(".").length, 3);
  });

  it("recusa senha errada com 401", async () => {
    const { status, body } = await request(app)
      .post("/api/auth/login")
      .send({ email: "bruno@example.com", password: "senha-errada-123" });

    assert.equal(status, 401);
    assert.equal(body.error, "E-mail ou senha inválidos.");
  });

  it("responde igual para e-mail inexistente, sem revelar quais contas existem", async () => {
    const { status, body } = await request(app)
      .post("/api/auth/login")
      .send({ email: "fantasma@example.com", password: senha });

    assert.equal(status, 401);
    assert.equal(body.error, "E-mail ou senha inválidos.");
  });
});

describe("sessão", () => {
  it("GET /api/auth/me devolve o usuário do token", async () => {
    const { body: sessao } = await request(app)
      .post("/api/auth/register")
      .send({ email: "carla@example.com", password: senha });

    const { status, body } = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${sessao.token}`);

    assert.equal(status, 200);
    assert.deepEqual(body.user, sessao.user);
  });

  it("o logout revoga o token", async () => {
    const { body: sessao } = await request(app)
      .post("/api/auth/register")
      .send({ email: "diego@example.com", password: senha });
    const autorizacao = { Authorization: `Bearer ${sessao.token}` };

    const logout = await request(app).post("/api/auth/logout").set(autorizacao);
    assert.equal(logout.status, 204);

    const { status, body } = await request(app).get("/api/auth/me").set(autorizacao);
    assert.equal(status, 401);
    assert.equal(body.error, "Token de autenticação revogado.");
  });
});