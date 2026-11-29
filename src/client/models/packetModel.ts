import { apiRequest } from "./apiClient.js";
import type { PacketPage, PacketRecord } from "./types.js";

export function listarPacotes(protocolo = ""): Promise<PacketRecord[]> {
  const filtro = protocolo ? `?protocol=${encodeURIComponent(protocolo)}` : "";
  return apiRequest(`/packetRecords${filtro}`);
}

export function listarPacotesPaginados(opcoes: {
  start: number;
  length: number;
  search: string;
  protocol: string;
  orderBy: string;
  direction: "asc" | "desc";
  draw: number;
}): Promise<PacketPage & { draw: number }> {
  const parametros = new URLSearchParams({
    start: String(opcoes.start),
    length: String(opcoes.length),
    search: opcoes.search,
    protocol: opcoes.protocol,
    orderBy: opcoes.orderBy,
    direction: opcoes.direction,
    draw: String(opcoes.draw),
  });
  return apiRequest(`/packetRecords?${parametros}`);
}

export function salvarPacote(
  id: string | null,
  dados: Record<string, string>,
): Promise<PacketRecord> {
  const caminho = `/packetRecords${id === null ? "" : `/${encodeURIComponent(id)}`}`;
  return apiRequest(caminho, {
    method: id === null ? "POST" : "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(dados),
  });
}

export function excluirPacote(id: string): Promise<void> {
  return apiRequest(`/packetRecords/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
