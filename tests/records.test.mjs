import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { criarAmbienteDeTeste } from "./helpers/testApp.mjs";

const { app, request, tokenDe, encerrar } =
  await criarAmbienteDeTeste("packethub-records-");
const token = await tokenDe("operador@example.com");
const auth = { Authorization: `Bearer ${token}` };

after(encerrar);

describe("nós (/api/nodeRecords)", () => {
  const novoNo = {
    host: "srv-teste",
    ip: "192.0.2.10",
    service: "HTTP",
    latency: "2 ms",
    load: "10%",
    status: "Operacional",
  };

  it("cria, busca, edita, lista e exclui", async () => {
    let resposta = await request(app).post("/api/nodeRecords").set(auth).send(novoNo);
    assert.equal(resposta.status, 201);
    assert.equal(resposta.body.host, "srv-teste");
    const { id } = resposta.body;

    resposta = await request(app).get(`/api/nodeRecords/${id}`).set(auth);
    assert.equal(resposta.status, 200);
    assert.equal(resposta.body.ip, "192.0.2.10");

    resposta = await request(app)
      .patch(`/api/nodeRecords/${id}`)
      .set(auth)
      .send({ service: "HTTP / teste" });
    assert.equal(resposta.status, 200);
    assert.equal(resposta.body.service, "HTTP / teste");
    assert.equal(resposta.body.host, "srv-teste", "campos não enviados permanecem");

    resposta = await request(app).get("/api/nodeRecords").set(auth);
    assert.equal(resposta.status, 200);
    assert.ok(resposta.body.some((no) => no.id === id));

    resposta = await request(app).delete(`/api/nodeRecords/${id}`).set(auth);
    assert.equal(resposta.status, 200);
    assert.deepEqual(resposta.body, {});

    resposta = await request(app).get(`/api/nodeRecords/${id}`).set(auth);
    assert.equal(resposta.status, 404);
    assert.equal(resposta.body.error, "Nó não encontrado.");
  });

  it("recusa campo não declarado com 400", async () => {
    const { status, body } = await request(app)
      .post("/api/nodeRecords")
      .set(auth)
      .send({ ...novoNo, hacker: 1 });

    assert.equal(status, 400);
    assert.equal(body.error, "Campo não permitido: hacker.");
  });

  it("recusa campo obrigatório ausente com 400", async () => {
    const { host, ...semHost } = novoNo;

    const { status, body } = await request(app)
      .post("/api/nodeRecords")
      .set(auth)
      .send(semHost);

    assert.equal(status, 400);
    assert.equal(body.error, "O campo host é obrigatório.");
  });

  it("recusa tipo errado com 400", async () => {
    const { status, body } = await request(app)
      .post("/api/nodeRecords")
      .set(auth)
      .send({ ...novoNo, ip: 123 });

    assert.equal(status, 400);
    assert.match(body.error, /ip/);
  });

  it("responde 404 ao editar ou excluir um nó inexistente", async () => {
    const edicao = await request(app)
      .patch("/api/nodeRecords/999999")
      .set(auth)
      .send({ service: "x" });
    const exclusao = await request(app).delete("/api/nodeRecords/999999").set(auth);

    assert.equal(edicao.status, 404);
    assert.equal(exclusao.status, 404);
  });
});

describe("pacotes (/api/packetRecords)", () => {
  const novoPacote = {
    time: "12:00:00.000",
    src: "192.0.2.1",
    dst: "192.0.2.2",
    protocol: "TCP",
    info: "teste",
    size: "64 B",
  };

  it("cria, busca, edita e exclui", async () => {
    let resposta = await request(app).post("/api/packetRecords").set(auth).send(novoPacote);
    assert.equal(resposta.status, 201);
    assert.equal(resposta.body.source, "manual");
    const { id } = resposta.body;

    resposta = await request(app)
      .patch(`/api/packetRecords/${id}`)
      .set(auth)
      .send({ info: "editado" });
    assert.equal(resposta.status, 200);
    assert.equal(resposta.body.info, "editado");

    resposta = await request(app).get(`/api/packetRecords/${id}`).set(auth);
    assert.equal(resposta.status, 200);
    assert.equal(resposta.body.info, "editado");

    resposta = await request(app).delete(`/api/packetRecords/${id}`).set(auth);
    assert.equal(resposta.status, 200);
    assert.deepEqual(resposta.body, {});

    resposta = await request(app).get(`/api/packetRecords/${id}`).set(auth);
    assert.equal(resposta.status, 404);
    assert.equal(resposta.body.error, "Pacote não encontrado.");
  });

  it("aceita info como objeto JSON", async () => {
    const { status, body } = await request(app)
      .post("/api/packetRecords")
      .set(auth)
      .send({ ...novoPacote, info: { flags: ["SYN"], windowSize: 1024 } });

    assert.equal(status, 201);
    assert.deepEqual(body.info, { flags: ["SYN"], windowSize: 1024 });
  });

  it("não deixa o cliente definir a origem (source)", async () => {
    const { status, body } = await request(app)
      .post("/api/packetRecords")
      .set(auth)
      .send({ ...novoPacote, source: "capture" });

    assert.equal(status, 400);
    assert.equal(body.error, "Campo não permitido: source.");
  });

  it("recusa dropped que não seja booleano", async () => {
    const { status, body } = await request(app)
      .post("/api/packetRecords")
      .set(auth)
      .send({ ...novoPacote, dropped: "sim" });

    assert.equal(status, 400);
    assert.equal(body.error, "Valor inválido para o campo dropped.");
  });

  describe("paginação e filtros", () => {
    before(async () => {
      for (const src of ["198.51.100.1", "198.51.100.2", "198.51.100.3"]) {
        await request(app)
          .post("/api/packetRecords")
          .set(auth)
          .send({ ...novoPacote, protocol: "UDP", src });
      }
    });

    it("devolve a página no formato do DataTables e repete o draw", async () => {
      const { status, body } = await request(app)
        .get("/api/packetRecords?draw=7&start=0&length=2&protocol=UDP")
        .set(auth);

      assert.equal(status, 200);
      assert.equal(body.draw, 7);
      assert.equal(body.recordsFiltered, 3);
      assert.ok(body.recordsTotal >= 3);
      assert.equal(body.data.length, 2);
      assert.ok(body.protocols.includes("UDP"));
    });

    it("ordena por id em ordem decrescente", async () => {
      const { body } = await request(app)
        .get("/api/packetRecords?start=0&length=3&protocol=UDP&orderBy=id&direction=desc")
        .set(auth);

      const ids = body.data.map((pacote) => Number(pacote.id));
      assert.deepEqual(ids, [...ids].sort((a, b) => b - a));
    });

    it("busca por texto", async () => {
      const { body } = await request(app)
        .get("/api/packetRecords?start=0&length=10&search=198.51.100.2")
        .set(auth);

      assert.equal(body.recordsFiltered, 1);
      assert.equal(body.data[0].src, "198.51.100.2");
    });

    it("filtra a lista completa por protocolo", async () => {
      const { status, body } = await request(app)
        .get("/api/packetRecords?protocol=UDP")
        .set(auth);

      assert.equal(status, 200);
      assert.ok(Array.isArray(body));
      assert.ok(body.length >= 3);
      assert.ok(body.every((pacote) => pacote.protocol === "UDP"));
    });
  });
});

describe("captura e camadas", () => {
  it("informa que a captura está desativada", async () => {
    const { status, body } = await request(app).get("/api/capture/options").set(auth);

    assert.equal(status, 200);
    assert.equal(body.enabled, false);
    assert.deepEqual(body.interfaces, []);
    assert.ok(body.message);
  });

  it("começa inativa", async () => {
    const { status, body } = await request(app).get("/api/capture").set(auth);

    assert.equal(status, 200);
    assert.equal(body.active, false);
  });

  it("recusa iniciar a captura com 503 quando desativada", async () => {
    const { status, body } = await request(app)
      .post("/api/capture/start")
      .set(auth)
      .send({ interface: "lo" });

    assert.equal(status, 503);
    assert.match(body.error, /Captura desativada/);
  });

  it("recusa parar a captura com 503 quando desativada", async () => {
    const { status } = await request(app).post("/api/capture/stop").set(auth);

    assert.equal(status, 503);
  });

  it("permite controlar a captura por HTTP remoto autenticado", async () => {
    const enabledAnterior = process.env.TCPDUMP_ENABLED;
    const interfacesAnterior = process.env.TCPDUMP_INTERFACES;
    process.env.TCPDUMP_ENABLED = "true";
    process.env.TCPDUMP_INTERFACES = "lo";
    try {
      const { status, body } = await request(app)
        .post("/api/capture/stop")
        .set(auth)
        .set("X-Forwarded-Proto", "http")
        .set("X-Forwarded-For", "192.168.1.25");

      assert.equal(status, 200);
      assert.equal(body.active, false);
    } finally {
      if (enabledAnterior === undefined) delete process.env.TCPDUMP_ENABLED;
      else process.env.TCPDUMP_ENABLED = enabledAnterior;
      if (interfacesAnterior === undefined) delete process.env.TCPDUMP_INTERFACES;
      else process.env.TCPDUMP_INTERFACES = interfacesAnterior;
    }
  });

  it("lista as três camadas padrão", async () => {
    const { status, body } = await request(app).get("/api/layers").set(auth);

    assert.equal(status, 200);
    assert.deepEqual(
      body.map((camada) => camada.id),
      ["application", "network", "transport"],
    );
  });
});