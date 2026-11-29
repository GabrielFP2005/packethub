import { isIP } from "node:net";
import { database } from "../infrastructure/database.js";
import type { NewNode, NodeRecord } from "./types.js";

function obterEnderecoIp(endpoint: string): string | null {
  const endereco = endpoint.trim().replace(/^\[|\]$/g, "");
  if (isIP(endereco)) return endereco;

  const semPorta = endereco.replace(/(?:\.|:)\d+$/, "");
  return isIP(semPorta) ? semPorta : null;
}

function descobrirNos(
  pacotes: { src: string; dst: string; protocol: string }[],
  nosCadastrados: NodeRecord[],
): NodeRecord[] {
  const ipsCadastrados = new Set(
    nosCadastrados.map((no) => no.ip.trim().toLowerCase()),
  );
  const protocolosPorIp = new Map<string, Map<string, number>>();

  for (const pacote of pacotes) {
    for (const endpoint of [pacote.src, pacote.dst]) {
      const ip = obterEnderecoIp(endpoint);
      if (!ip || ipsCadastrados.has(ip.toLowerCase())) continue;

      const protocolos = protocolosPorIp.get(ip) || new Map<string, number>();
      const protocolo = pacote.protocol.trim();
      if (protocolo) protocolos.set(protocolo, (protocolos.get(protocolo) || 0) + 1);
      protocolosPorIp.set(ip, protocolos);
    }
  }

  return [...protocolosPorIp]
    .map(([ip, protocolos]) => ({
      id: `captured:${ip}`,
      host: ip,
      ip,
      service: [...protocolos]
        .sort(
          ([protocoloA, quantidadeA], [protocoloB, quantidadeB]) =>
            quantidadeB - quantidadeA || protocoloA.localeCompare(protocoloB),
        )
        .map(([protocolo]) => protocolo)
        .join(", ") || "Não identificado",
      latency: "Não aferida",
      load: "Não aferida",
      status: "Observado",
      discovered: true,
    }))
    .sort((left, right) => left.ip.localeCompare(right.ip));
}

export async function listarNos(): Promise<NodeRecord[]> {
  const [nos, pacotesCapturados] = await Promise.all([
    database.node.findMany(),
    database.packet.findMany({
      where: { source: "capture" },
      select: { src: true, dst: true, protocol: true },
    }),
  ]);
  const nosOrdenados = nos.sort((left, right) =>
    left.id.localeCompare(right.id, undefined, { numeric: true }),
  );
  return [
    ...nosOrdenados,
    ...descobrirNos(pacotesCapturados, nosOrdenados),
  ];
}

export async function obterNo(id: string): Promise<NodeRecord | null> {
  return database.node.findUnique({ where: { id } });
}

export async function criarNo(
  dados: NewNode,
  userId: string,
): Promise<NodeRecord> {
  return database.$transaction(async (transaction) => {
    const [proximo] = await transaction.$queryRaw<{ id: number }[]>`
      SELECT COALESCE(MAX(CAST(id AS INTEGER)), 0) + 1 AS id FROM nodes
    `;
    return transaction.node.create({
      data: { ...dados, id: String(proximo.id), createdByUserId: userId },
    });
  });
}

export async function atualizarNo(
  id: string,
  alteracoes: Partial<NewNode>,
): Promise<NodeRecord | null> {
  return database.$transaction(async (transaction) => {
    const atual = await transaction.node.findUnique({ where: { id } });
    if (!atual) return null;
    return transaction.node.update({ where: { id }, data: alteracoes });
  });
}

export async function excluirNo(id: string): Promise<boolean> {
  const resultado = await database.node.deleteMany({ where: { id } });
  return resultado.count > 0;
}
