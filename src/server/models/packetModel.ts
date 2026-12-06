import { Prisma } from "@prisma/client";
import { database } from "../infrastructure/database.js";
import type { NewPacket, Packet } from "./types.js";

const limiteArmazenamentoPacotesBytes = 10_000_000;

function mapearPacote(linha: {
  id: string;
  time: string;
  src: string;
  dst: string;
  protocol: string;
  infoJson: string;
  size: string;
  dropped: boolean | null;
  source: string;
}): Packet {
  const pacote: Packet = {
    id: linha.id,
    time: linha.time,
    src: linha.src,
    dst: linha.dst,
    protocol: linha.protocol,
    info: JSON.parse(linha.infoJson) as Packet["info"],
    size: linha.size,
  };
  if (linha.dropped !== null) pacote.dropped = linha.dropped;
  if (linha.source) pacote.source = linha.source as Packet["source"];
  return pacote;
}

async function descartarPacotesMaisAntigos(
  transaction: Prisma.TransactionClient,
): Promise<void> {
  let armazenamento = await transaction.packetStorage.findUniqueOrThrow({
    where: { id: 1 },
  });

  while (armazenamento.totalBytes >= limiteArmazenamentoPacotesBytes) {
    const [maisAntigo] = await transaction.$queryRaw<{ id: string }[]>`
      SELECT id FROM packets ORDER BY rowid LIMIT 1
    `;
    if (!maisAntigo) return;
    await transaction.packet.delete({ where: { id: maisAntigo.id } });
    armazenamento = await transaction.packetStorage.findUniqueOrThrow({
      where: { id: 1 },
    });
  }
}

export async function aplicarLimiteArmazenamentoPacotes(): Promise<void> {
  await database.$transaction(descartarPacotesMaisAntigos);
}

export async function listarPacotes(protocolo = "", userId?: string): Promise<Packet[]> {
  const filtroUsuario: Prisma.PacketWhereInput | undefined = userId
    ? { OR: [{ createdByUserId: userId }, { source: "demo" }] }
    : undefined;
  const pacotes = await database.packet.findMany({
    where: {
      ...(protocolo ? { protocol: protocolo } : {}),
      ...filtroUsuario,
    },
  });
  return pacotes
    .sort((left, right) =>
      left.id.localeCompare(right.id, undefined, { numeric: true }),
    )
    .map(mapearPacote);
}

export async function listarPacotesPaginados(opcoes: {
  start: number;
  length: number;
  protocol?: string;
  search?: string;
  orderBy?: string;
  direction?: "asc" | "desc";
  userId?: string;
}): Promise<{
  data: Packet[];
  recordsTotal: number;
  recordsFiltered: number;
  protocols: string[];
}> {
  const start = Math.max(0, Math.floor(opcoes.start));
  const length = Math.min(100, Math.max(1, Math.floor(opcoes.length)));
  const orderFields = ["id", "time", "src", "dst", "protocol", "info", "size"];
  const orderBy = orderFields.includes(opcoes.orderBy || "")
    ? opcoes.orderBy!
    : "time";
  const where: Prisma.PacketWhereInput = {};
  if (opcoes.protocol) where.protocol = opcoes.protocol;
  if (opcoes.search) {
    where.OR = [
      { id: { contains: opcoes.search } },
      { time: { contains: opcoes.search } },
      { src: { contains: opcoes.search } },
      { dst: { contains: opcoes.search } },
      { protocol: { contains: opcoes.search } },
      { infoJson: { contains: opcoes.search } },
      { size: { contains: opcoes.search } },
    ];
  }
  if (opcoes.userId) {
    where.AND = [{ OR: [{ createdByUserId: opcoes.userId }, { source: "demo" }] }];
  }
  const orderField = orderBy === "info" ? "infoJson" : orderBy;
  const condicoesSql: Prisma.Sql[] = [];
  if (opcoes.protocol) {
    condicoesSql.push(Prisma.sql`protocol = ${opcoes.protocol}`);
  }
  if (opcoes.search) {
    const busca = `%${opcoes.search}%`;
    condicoesSql.push(Prisma.sql`(
      id LIKE ${busca} OR time LIKE ${busca} OR src LIKE ${busca} OR
      dst LIKE ${busca} OR protocol LIKE ${busca} OR
      info_json LIKE ${busca} OR size LIKE ${busca}
    )`);
  }
  if (opcoes.userId) {
    condicoesSql.push(Prisma.sql`(created_by_user_id = ${opcoes.userId} OR source = 'demo')`);
  }
  const whereSql = condicoesSql.length
    ? Prisma.sql`WHERE ${Prisma.join(condicoesSql, " AND ")}`
    : Prisma.empty;
  const orderColumns: Record<string, string> = {
    id: 'CAST("id" AS INTEGER)',
    time: '"time"',
    src: '"src"',
    dst: '"dst"',
    protocol: '"protocol"',
    info: '"info_json"',
    size: '"size"',
  };
  const orderSql = Prisma.raw(orderColumns[orderBy] || orderColumns.id);
  const directionSql = Prisma.raw(opcoes.direction === "asc" ? "ASC" : "DESC");

  const ownerWhere = opcoes.userId
    ? { OR: [{ createdByUserId: opcoes.userId }, { source: "demo" }] }
    : undefined;

  const [recordsTotal, recordsFiltered, ids, protocolos] = await Promise.all([
    database.packet.count({ where: ownerWhere }),
    database.packet.count({ where }),
    database.$queryRaw<{ id: string }[]>`
      SELECT id FROM packets ${whereSql}
      ORDER BY ${orderSql} ${directionSql}
      LIMIT ${length} OFFSET ${start}
    `,
    database.$queryRaw<{ protocol: string }[]>`
      SELECT DISTINCT protocol FROM packets
      WHERE created_by_user_id = ${opcoes.userId ?? ""} OR source = 'demo'
      ORDER BY protocol
    `,
  ]);
  const pacotes = ids.length
    ? await database.packet.findMany({ where: { id: { in: ids.map(({ id }) => id) } } })
    : [];
  const pacotesPorId = new Map(pacotes.map((pacote) => [pacote.id, pacote]));

  return {
    data: ids.flatMap(({ id }) => {
      const pacote = pacotesPorId.get(id);
      return pacote ? [mapearPacote(pacote)] : [];
    }),
    recordsTotal,
    recordsFiltered,
    protocols: protocolos.map(({ protocol }) => protocol),
  };
}

export async function obterPacote(id: string, userId?: string): Promise<Packet | null> {
  const pacote = await database.packet.findFirst({
    where: {
      id,
      ...(userId
        ? { OR: [{ createdByUserId: userId }, { source: "demo" }] }
        : {}),
    },
  });
  return pacote ? mapearPacote(pacote) : null;
}

export async function criarPacote(
  dados: NewPacket,
  userId?: string,
): Promise<Packet> {
  return database.$transaction(async (transaction) => {
    const [proximo] = await transaction.$queryRaw<{ id: bigint }[]>`
      SELECT COALESCE(MAX(CAST(id AS INTEGER)), 0) + 1 AS id FROM packets
    `;
    const criado = await transaction.packet.create({
      data: {
        id: String(proximo.id),
        time: dados.time,
        src: dados.src,
        dst: dados.dst,
        protocol: dados.protocol,
        infoJson: JSON.stringify(dados.info),
        size: dados.size,
        dropped: dados.dropped ?? null,
        source: dados.source ?? (userId ? "manual" : "capture"),
        createdByUserId: userId ?? null,
      },
    });
    await descartarPacotesMaisAntigos(transaction);
    return mapearPacote(criado);
  });
}

export async function criarPacotes(dados: NewPacket[], userId?: string): Promise<void> {
  if (dados.length === 0) return;

  await database.$transaction(async (transaction) => {
    const [proximo] = await transaction.$queryRaw<{ id: bigint }[]>`
      SELECT COALESCE(MAX(CAST(id AS INTEGER)), 0) + 1 AS id FROM packets
    `;
    await transaction.packet.createMany({
      data: dados.map((pacote, indice) => ({
        id: String(proximo.id + BigInt(indice)),
        time: pacote.time,
        src: pacote.src,
        dst: pacote.dst,
        protocol: pacote.protocol,
        infoJson: JSON.stringify(pacote.info),
        size: pacote.size,
        dropped: pacote.dropped ?? null,
        source: pacote.source ?? "capture",
        createdByUserId: userId,
      })),
    });
    await descartarPacotesMaisAntigos(transaction);
  });
}

export async function limparPacotesDemonstrativos(): Promise<number> {
  const resultado = await database.packet.deleteMany({ where: { source: "demo" } });
  return resultado.count;
}

export async function limparPacotesCapturados(): Promise<number> {
  const resultado = await database.packet.deleteMany({
    where: { source: "capture" },
  });
  return resultado.count;
}

export async function atualizarPacote(
  id: string,
  alteracoes: Partial<NewPacket>,
  userId: string,
): Promise<Packet | null> {
  return database.$transaction(async (transaction) => {
    const atual = await transaction.packet.findFirst({
      where: { id, createdByUserId: userId },
    });
    if (!atual) return null;
    const atualizado = await transaction.packet.update({
      where: { id },
      data: {
        ...(alteracoes.time !== undefined && { time: alteracoes.time }),
        ...(alteracoes.src !== undefined && { src: alteracoes.src }),
        ...(alteracoes.dst !== undefined && { dst: alteracoes.dst }),
        ...(alteracoes.protocol !== undefined && { protocol: alteracoes.protocol }),
        ...(alteracoes.info !== undefined && {
          infoJson: JSON.stringify(alteracoes.info),
        }),
        ...(alteracoes.size !== undefined && { size: alteracoes.size }),
        ...(alteracoes.dropped !== undefined && {
          dropped: alteracoes.dropped,
        }),
      },
    });
    await descartarPacotesMaisAntigos(transaction);
    return mapearPacote(atualizado);
  });
}

export async function excluirPacote(id: string, userId: string): Promise<boolean> {
  const resultado = await database.packet.deleteMany({
    where: { id, createdByUserId: userId },
  });
  return resultado.count > 0;
}
