import { elemento, formatarNumero, mostrarErro } from "./dom.js";
import { encontrarHostDoEndpoint } from "../models/hostTraffic.js";
import { listarPacotesPaginados } from "../models/packetModel.js";
import { obterEstiloProtocolo } from "./protocolView.js";
import type { NodeRecord, PacketPage, PacketRecord } from "../models/types.js";
import type { RecordActions } from "./types.js";
import {
  adicionarBotoesDeAcao,
  inicializarTabela,
  obterInstanciaTabela,
} from "./tableView.js";

function escaparCampoCSV(valor: unknown): string {
  const texto = String(valor ?? "");
  const seguro = /^[\t\r ]*[=+\-@]/.test(texto) ? `'${texto}` : texto;
  return `"${seguro.replace(/"/g, '""')}"`;
}

function baixarCSV(nomeArquivo: string, linhas: string[][]) {
  const conteudo = linhas
    .map((linha) => linha.map(escaparCampoCSV).join(","))
    .join("\r\n");
  const arquivo = new Blob(["\uFEFF", conteudo], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement("a");
  link.href = url;
  link.download = nomeArquivo;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportarPacotesCSV(pacotes: PacketRecord[]) {
  const cabecalhos = ["ID", "Horário", "Origem", "Destino", "Protocolo", "Informação", "Tamanho"];
  const linhas = pacotes.map((pacote) => [
    /^\d+$/.test(pacote.id)
      ? formatarNumero.format(Number(pacote.id))
      : pacote.id,
    pacote.time,
    pacote.src,
    pacote.dst,
    pacote.protocol,
    textoDaInformacao(pacote),
    pacote.size,
  ]);
  baixarCSV("pacotes.csv", [cabecalhos, ...linhas]);
}

function textoDaInformacao(pacote: PacketRecord): string {
  if (typeof pacote.info === "string") return pacote.info;
  const info = pacote.info;
  if ("flags" in info && Array.isArray(info.flags)) {
    let texto = `[${info.flags.join(",")}]`;
    if (info.sequenceNumber) texto += ` Seq=${info.sequenceNumber}`;
    if (info.windowSize) texto += ` Win=${info.windowSize}`;
    if (info.payloadLength) texto += ` Len=${info.payloadLength}`;
    return texto;
  }
  if ("queryType" in info) {
    return `${info.queryType} ${info.recordType} ${info.domain}`;
  }
  return "summary" in info && typeof info.summary === "string"
    ? info.summary
    : "—";
}

function atualizarFiltroProtocolos(protocolos: string[]) {
  const filtro = document.querySelector<HTMLSelectElement>("#protocol-filter");
  if (!filtro) return;

  const selecionado = filtro.value;
  protocolos = [...protocolos].sort((primeiro, segundo) =>
    primeiro.localeCompare(segundo),
  );
  const opcoes = [elemento("option", "", "Todos os protocolos")];
  opcoes[0].value = "";
  for (const protocolo of protocolos) {
    const opcao = elemento("option", "", protocolo);
    opcao.value = protocolo;
    opcoes.push(opcao);
  }
  filtro.replaceChildren(...opcoes);
  filtro.value = protocolos.includes(selecionado) ? selecionado : "";
}

export function filtrarPacotesPorProtocolo(protocolo: string) {
  const tabela = document.querySelector("#packets-body")?.closest("table") as
    | HTMLTableElement
    | undefined;
  const instancia = tabela && obterInstanciaTabela(tabela);
  if (!instancia) return;

  const expressao = protocolo
    ? `^${protocolo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`
    : "";
  instancia.column(4).search(expressao, true, false).draw();
}

export function mostrarPacotes(
  nos: NodeRecord[],
  acoes: RecordActions,
) {
  const tabela = document.querySelector<HTMLTableSectionElement>("#packets-body");
  const tabelaCompleta = tabela?.closest("table");
  if (!tabelaCompleta) return;

  const instanciaExistente = obterInstanciaTabela(tabelaCompleta);
  if (instanciaExistente) {
    instanciaExistente.draw(false);
    return;
  }

  const requestOrderFields = ["id", "time", "src", "dst", "protocol", "info", "size"];
  const columns = [
    {
      data: "id",
      className: "px-5 py-4 fw-bold text-subdued",
      render: (id: string, type: string) => {
        const displayId = /^\d+$/.test(id)
          ? formatarNumero.format(Number(id))
          : id;
        return type === "display" ? escaparHtml(displayId) : id;
      },
    },
    {
      data: "time",
      className: "px-5 py-4 text-muted-brand",
      render: (value: string, type: string) => renderizarTexto(value, type),
    },
    {
      data: "src",
      className: "px-5 py-4",
      render: (value: string, type: string) => renderizarTexto(value, type),
    },
    {
      data: "dst",
      className: "px-5 py-4",
      render: (value: string, type: string) => renderizarTexto(value, type),
    },
    {
      data: "protocol",
      className: "px-5 py-4",
      render: (value: string, type: string) =>
        type === "display"
          ? `<b class="badge rounded-1 px-2 py-1 ${obterEstiloProtocolo(value).badge}">${escaparHtml(value)}</b>`
          : value,
    },
    {
      data: "info",
      className: "px-5 py-4",
      render: (_value: unknown, type: string, pacote: PacketRecord) =>
        renderizarTexto(textoDaInformacao(pacote), type),
    },
    {
      data: "size",
      className: "px-5 py-4",
      render: (value: string, type: string) => renderizarTexto(value, type),
    },
    { data: null, defaultContent: "", className: "px-5 py-4" },
  ];

  inicializarTabela(tabelaCompleta, {
    serverSide: true,
    processing: true,
    searchDelay: 300,
    pageLength: 5,
    lengthMenu: [[5, 50, 100], [5, 50, 100]],
    order: [[0, "desc"]],
    columns,
    columnDefs: [{ targets: -1, orderable: false, searchable: false }],
    ajax: (
      request: {
        draw: number;
        start: number;
        length: number;
        search?: { value: string };
        order?: { column: number; dir: "asc" | "desc" }[];
        columns?: { search?: { value: string } }[];
      },
      callback: (response: PacketPage & { draw: number }) => void,
    ) => {
      const protocoloComRegex = request.columns?.[4]?.search?.value || "";
      const protocolo = protocoloComRegex.startsWith("^") && protocoloComRegex.endsWith("$")
        ? protocoloComRegex.slice(1, -1).replace(/\\(.)/g, "$1")
        : "";
      const ordem = request.order?.[0];
      void listarPacotesPaginados({
        draw: request.draw,
        start: request.start,
        length: request.length,
        search: request.search?.value || "",
        protocol: protocolo,
        orderBy: requestOrderFields[ordem?.column ?? 0] || "id",
        direction: ordem?.dir || "desc",
      })
        .then((pagina) => {
          atualizarFiltroProtocolos(pagina.protocols);
          callback(pagina);
        })
        .catch((erro: unknown) => {
          mostrarErro(erro);
          callback({
            draw: request.draw,
            recordsTotal: 0,
            recordsFiltered: 0,
            data: [],
            protocols: [],
          });
        });
    },
    createdRow: (linha: HTMLTableRowElement, pacote: PacketRecord) => {
      const origemCadastrada = pacote.source === "capture"
        ? encontrarHostDoEndpoint(pacote.src, nos)
        : undefined;
      const destinoCadastrado = pacote.source === "capture"
        ? encontrarHostDoEndpoint(pacote.dst, nos)
        : undefined;
      const hostsCadastrados = [
        ...new Set(
          [origemCadastrada?.host, destinoCadastrado?.host].filter(
            (host): host is string => Boolean(host),
          ),
        ),
      ];

      if (origemCadastrada) {
        linha.cells[2].appendChild(
          elemento(
            "span",
            "ms-2 badge rounded-1 px-2 py-1 tiny-text bg-brand-blue-pale text-blue-brand",
            origemCadastrada.host,
          ),
        );
      }
      if (destinoCadastrado) {
        linha.cells[3].appendChild(
          elemento(
            "span",
            "ms-2 badge rounded-1 px-2 py-1 tiny-text bg-brand-blue-pale text-blue-brand",
            destinoCadastrado.host,
          ),
        );
      }
      if (hostsCadastrados.length > 0) {
        linha.title = `Comunicação com host cadastrado: ${hostsCadastrados.join(", ")}`;
        for (const celula of linha.cells) {
          celula.classList.add("bg-brand-blue-pale");
        }
      }
      adicionarBotoesDeAcao(linha.cells[7], "packets", pacote, acoes);
    },
    language: { emptyTable: "Nenhum pacote encontrado." },
  });

  const botaoExportar = document.querySelector<HTMLButtonElement>("#export-packets");
  if (botaoExportar) botaoExportar.disabled = false;
}

function renderizarTexto(valor: unknown, tipo: string): string {
  const texto = String(valor ?? "");
  return tipo === "display" ? escaparHtml(texto) : texto;
}

function escaparHtml(valor: string): string {
  return valor.replace(/[&<>"']/g, (caractere) => {
    const entidades: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entidades[caractere];
  });
}
