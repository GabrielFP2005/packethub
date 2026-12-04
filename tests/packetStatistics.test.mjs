import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calcularResumoPacotes } from "../dist/client/models/packetStatistics.js";

function pacote(sobrescritas = {}) {
  return {
    id: "1",
    time: "12:00:00.000",
    src: "192.0.2.1",
    dst: "192.0.2.2",
    protocol: "TCP",
    info: "teste",
    size: "64 B",
    ...sobrescritas,
  };
}

describe("calcularResumoPacotes", () => {
  it("lida com a lista vazia sem dividir por zero", () => {
    const resumo = calcularResumoPacotes([]);

    assert.equal(resumo.captured, 0);
    assert.equal(resumo.rate, 0);
    assert.equal(resumo.dataLabel, "N/D");
    assert.equal(resumo.droppedPct, null);
    assert.deepEqual(resumo.protocols, []);
  });

  it("conta por protocolo e ordena do mais frequente para o menos", () => {
    const resumo = calcularResumoPacotes([
      pacote({ protocol: "UDP" }),
      pacote({ protocol: "TCP" }),
      pacote({ protocol: "TCP" }),
    ]);

    assert.equal(resumo.captured, 3);
    assert.deepEqual(
      resumo.protocols.map(({ name, total }) => [name, total]),
      [["TCP", 2], ["UDP", 1]],
    );
    assert.match(resumo.protocols[0].percentage, /^66[,.]7/);
    assert.equal(resumo.protocols[0].label, "Conexões observadas");
  });

  it("usa um rótulo genérico para protocolos sem descrição própria", () => {
    const [protocolo] = calcularResumoPacotes([pacote({ protocol: "LLDP" })]).protocols;

    assert.equal(protocolo.label, "Pacotes LLDP");
  });

  it("soma os tamanhos e converte a unidade", () => {
    const resumo = calcularResumoPacotes([
      pacote({ size: "500 B" }),
      pacote({ size: "500 B" }),
    ]);

    assert.equal(resumo.dataLabel, "1 KB");
  });

  it("ignora tamanhos que não consegue interpretar", () => {
    const resumo = calcularResumoPacotes([
      pacote({ size: "64 B" }),
      pacote({ size: "abc" }),
    ]);

    assert.equal(resumo.dataLabel, "64 B");
  });

  it("calcula a taxa em pacotes por segundo", () => {
    const resumo = calcularResumoPacotes([
      pacote({ time: "12:00:00.000" }),
      pacote({ time: "12:00:01.000" }),
      pacote({ time: "12:00:02.000" }),
    ]);

    assert.equal(resumo.rate, 1);
  });

  it("devolve taxa 0 com um único pacote ou horários iguais", () => {
    assert.equal(calcularResumoPacotes([pacote()]).rate, 0);
    assert.equal(calcularResumoPacotes([pacote(), pacote()]).rate, 0);
  });

  it("só informa descartados quando todos os pacotes têm essa medição", () => {
    const medido = calcularResumoPacotes([
      pacote({ dropped: true }),
      pacote({ dropped: false }),
    ]);
    const parcial = calcularResumoPacotes([pacote({ dropped: true }), pacote()]);

    assert.equal(medido.droppedPct, "50%");
    assert.equal(parcial.droppedPct, null);
  });
});