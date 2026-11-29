import {
  excluirPacote,
  listarPacotes,
  salvarPacote,
} from "../models/packetModel.js";
import {
  excluirNo,
  listarNos,
  salvarNo,
} from "../models/nodeModel.js";
import {
  listarCamadas,
  iniciarCaptura,
  obterCaptura,
  obterOpcoesCaptura,
  pararCaptura,
} from "../models/networkModel.js";
import {
  encerrarSessao,
  obterUsuario,
} from "../models/authModel.js";
import { tokenSessionKey } from "../models/apiClient.js";
import { calcularResumoPacotes } from "../models/packetStatistics.js";
import { limparErro, mostrarErro } from "../views/dom.js";
import {
  lerDadosFormulario,
  abrirFormulario,
} from "../views/recordForm.js";
import {
  filtrarPacotesPorProtocolo,
  exportarPacotesCSV,
  mostrarPacotes,
} from "../views/packetView.js";
import {
  mostrarAlertas,
  mostrarNos,
  mostrarResumoNos,
} from "../views/nodeView.js";
import {
  mostrarCamadas,
  mostrarCaptura,
  mostrarOpcoesCaptura,
  mostrarResumo,
} from "../views/dashboardView.js";
import type {
  Capture,
  NodeRecord,
  PacketSummary,
  PacketRecord,
  Resource,
} from "../models/types.js";
import type { RecordActions } from "../views/types.js";
import { obterInstanciaTabela } from "../views/tableView.js";

let pacotes: PacketRecord[] = [];
let nos: NodeRecord[] = [];
let pacotesCarregados = false;
let nosCarregados = false;
let captura: Capture = {
  interface: "",
  command: "",
  duration: "",
  filter: "",
  active: false,
};
let resumoCaptura: PacketSummary | null = null;
const protocoloInicial = new URLSearchParams(window.location.search).get("protocol") || "";
let protocoloInicialAplicado = false;
let recursoEditado: Resource = "nodes";
let idEditado: string | null = null;
let temporizadorCaptura: number | null = null;
let temporizadorResumo: number | null = null;
let atualizacaoCapturaEmAndamento = false;
let atualizacaoResumoEmAndamento = false;

const acoesRegistro: RecordActions = {
  editar(recurso, registro) {
    recursoEditado = recurso;
    idEditado = registro.id;
    abrirFormulario(recurso, registro);
  },
  excluir: excluirRegistro,
};

async function carregarPacotes() {
  nos = nosCarregados ? nos : await listarNos();
  nosCarregados = true;
  mostrarPacotes(nos, acoesRegistro);
  const filtro = document.querySelector<HTMLSelectElement>("#protocol-filter");
  if (!protocoloInicialAplicado && filtro) {
    if ([...filtro.options].some((opcao) => opcao.value === protocoloInicial)) {
      filtro.value = protocoloInicial;
      filtrarPacotesPorProtocolo(protocoloInicial);
    }
    protocoloInicialAplicado = true;
  }
}

async function carregarNos() {
  const [novosNos, pacotesCapturados] = await Promise.all([
    listarNos(),
    listarPacotes(),
  ]);
  nos = novosNos;
  pacotes = pacotesCapturados;
  nosCarregados = true;
  pacotesCarregados = true;
  mostrarNos(nos, pacotes, acoesRegistro);
  mostrarAlertas(nos);
  mostrarResumoNos(nos);
}

async function carregarResumo() {
  pacotes = await listarPacotes();
  pacotesCarregados = true;
  resumoCaptura = calcularResumoPacotes(pacotes);
  mostrarResumo(resumoCaptura);
}

function possuiMetricasResumo(): boolean {
  return Boolean(
    document.querySelector("#stat-captured") ||
      document.querySelector("#protocols") ||
      document.querySelector("#protocol-cards") ||
      document.querySelector("[data-protocol]") ||
      document.querySelector("[data-report]"),
  );
}

async function carregarCaptura() {
  const possuiControles = Boolean(document.querySelector("#capture-toggle"));
  const opcoes = possuiControles ? await obterOpcoesCaptura() : null;
  captura = await obterCaptura();
  mostrarCaptura(captura);
  if (opcoes) mostrarOpcoesCaptura(opcoes, captura.active);
  if (captura.active) monitorarCaptura();
}

async function carregarCamadas() {
  mostrarCamadas(await listarCamadas());
}

async function carregarPagina() {
  limparErro();
  try {
    if (document.querySelector("#packets-body")) await carregarPacotes();
    if (
      document.querySelector("#nodes-body") ||
      document.querySelector("#alerts-body") ||
      document.querySelector("[data-alert-count]")
    ) {
      await carregarNos();
      if (document.querySelector("#nodes-body")) {
        captura = await obterCaptura();
        if (captura.active) monitorarCaptura();
      }
    }
    if (possuiMetricasResumo()) {
      await carregarResumo();
      monitorarResumo();
    }
    if (
      document.querySelector("#capture-interface") ||
      document.querySelector("#capture-agent-interface")
    ) {
      await carregarCaptura();
    }
    if (document.querySelector("#layer-application")) await carregarCamadas();
  } catch (erro) {
    mostrarErro(erro);
  }
}

async function salvarRegistro(evento: Event) {
  evento.preventDefault();
  limparErro();

  try {
    const formulario = evento.currentTarget;
    if (!(formulario instanceof HTMLFormElement)) return;
    const dados = lerDadosFormulario(formulario);
    if (recursoEditado === "packets") {
      await salvarPacote(idEditado, dados);
    } else {
      await salvarNo(idEditado, dados);
    }
    document.querySelector<HTMLDialogElement>("#record-dialog")?.close();

    if (recursoEditado === "packets") await carregarPacotes();
    else await carregarNos();
  } catch (erro) {
    mostrarErro(erro);
  }
}

async function excluirRegistro(recurso: Resource, id: string) {
  if (!confirm(`Excluir o registro ${id}?`)) return;
  limparErro();

  try {
    if (recurso === "packets") await excluirPacote(id);
    else await excluirNo(id);
    if (recurso === "packets") await carregarPacotes();
    else await carregarNos();
  } catch (erro) {
    mostrarErro(erro);
  }
}

async function alternarCaptura() {
  limparErro();
  try {
    if (captura.active) {
      captura = await pararCaptura();
    } else {
      const interfaceSelect =
        document.querySelector<HTMLSelectElement>("#capture-interface-select");
      const filtroInput =
        document.querySelector<HTMLInputElement>("[data-capture-filter]");
      const limiteInput =
        document.querySelector<HTMLInputElement>("#capture-packet-limit");
      if (!interfaceSelect?.value || !filtroInput || !limiteInput) {
        throw new Error("Selecione uma interface autorizada e configure a captura.");
      }
      const limitePacotes = Number(limiteInput.value);
      if (!Number.isInteger(limitePacotes) || limitePacotes < 1 || limitePacotes > 1000) {
        throw new Error("O limite deve estar entre 1 e 1000 pacotes.");
      }
      captura = await iniciarCaptura(
        interfaceSelect.value,
        filtroInput.value.trim(),
        limitePacotes,
      );
    }
    await carregarCaptura();
  } catch (erro) {
    mostrarErro(erro);
  }
}

function monitorarCaptura() {
  if (temporizadorCaptura !== null) return;
  temporizadorCaptura = window.setInterval(async () => {
    if (atualizacaoCapturaEmAndamento) return;
    atualizacaoCapturaEmAndamento = true;
    try {
      captura = await obterCaptura();
      mostrarCaptura(captura);
      if (!captura.active) {
        if (document.querySelector("#nodes-body")) await carregarNos();
        else if (document.querySelector("#packets-body")) await carregarPacotes();
        window.clearInterval(temporizadorCaptura!);
        temporizadorCaptura = null;
        return;
      }
      if (document.querySelector("#packets-body")) await carregarPacotes();
      if (document.querySelector("#nodes-body")) await carregarNos();
    } catch (erro) {
      mostrarErro(erro);
      if (temporizadorCaptura !== null) {
        window.clearInterval(temporizadorCaptura);
        temporizadorCaptura = null;
      }
    } finally {
      atualizacaoCapturaEmAndamento = false;
    }
  }, 2000);
}

function monitorarResumo() {
  if (temporizadorResumo !== null || !possuiMetricasResumo()) return;
  temporizadorResumo = window.setInterval(async () => {
    if (atualizacaoResumoEmAndamento || document.hidden) return;
    atualizacaoResumoEmAndamento = true;
    try {
      await carregarResumo();
    } catch (erro) {
      mostrarErro(erro);
    } finally {
      atualizacaoResumoEmAndamento = false;
    }
  }, 2000);
}

function mostrarSessao(email: string): void {
  const principal = document.querySelector("main");
  if (!principal) return;

  const controles = document.createElement("div");
  controles.className = "mb-3 d-flex align-items-center justify-content-end gap-3";
  const usuario = document.createElement("span");
  usuario.className = "nano-text text-subdued";
  usuario.textContent = email;
  const sair = document.createElement("button");
  sair.className = "btn btn-outline-secondary btn-sm";
  sair.type = "button";
  sair.textContent = "Sair";
  sair.addEventListener("click", async () => {
    sair.disabled = true;
    try {
      await encerrarSessao();
    } catch (erro) {
      mostrarErro(erro);
    } finally {
      window.location.replace("/login.html");
    }
  });
  controles.append(usuario, sair);
  principal.prepend(controles);
}

async function iniciarAplicacao(): Promise<void> {
  if (!sessionStorage.getItem(tokenSessionKey)) {
    window.location.replace(
      `/login.html?next=${encodeURIComponent(location.pathname + location.search)}`,
    );
    return;
  }
  try {
    const sessao = await obterUsuario();
    mostrarSessao(sessao.user.email);
    await carregarPagina();
  } catch (erro) {
    mostrarErro(erro);
  }
}

function filtrarTabelaPorBusca(idCampo: string, seletorTabela: string): void {
  const campo = document.querySelector<HTMLInputElement>(idCampo);
  const tabela = document.querySelector(seletorTabela)?.closest("table") as
    | HTMLTableElement
    | null;
  if (!campo || !tabela) return;
  let temporizador: number | null = null;
  campo.addEventListener("input", () => {
    if (temporizador !== null) window.clearTimeout(temporizador);
    temporizador = window.setTimeout(() => {
      obterInstanciaTabela(tabela)?.search(campo.value).draw();
    }, 250);
  });
}

async function exportarPacotesFiltrados(): Promise<void> {
  const protocolo = document.querySelector<HTMLSelectElement>("#protocol-filter")?.value || "";
  const busca = document.querySelector<HTMLInputElement>("#packet-search")?.value
    .trim()
    .toLocaleLowerCase() || "";
  const pacotesExportados = await listarPacotes(protocolo);
  const filtrados = busca
    ? pacotesExportados.filter((pacote) =>
        [
          pacote.id,
          pacote.time,
          pacote.src,
          pacote.dst,
          pacote.protocol,
          typeof pacote.info === "string"
            ? pacote.info
            : JSON.stringify(pacote.info),
          pacote.size,
        ].some((valor) => String(valor ?? "").toLocaleLowerCase().includes(busca)),
      )
    : pacotesExportados;
  exportarPacotesCSV(filtrados);
}

function filtrarNosPorStatus(): void {
  const filtro = document.querySelector<HTMLSelectElement>(
    "#node-status-filter",
  );
  const tabela = document.querySelector("#nodes-body")?.closest("table") as
    | HTMLTableElement
    | null;
  if (!filtro || !tabela) return;
  filtro.addEventListener("change", () => {
    const expressao = filtro.value
      ? `^\\s*●\\s*${filtro.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`
      : "";
    obterInstanciaTabela(tabela)?.column(5).search(expressao, true, false).draw();
  });
}

function exportarRelatorioCSV(): void {
  const linhas: string[][] = [["Métrica", "Valor"]];
  document.querySelectorAll<HTMLElement>("[data-report]").forEach((elemento) => {
    linhas.push([
      elemento.parentElement?.querySelector("p")?.textContent?.trim() || "",
      elemento.textContent?.trim() || "",
    ]);
  });
  for (const id of [
    "report-nodes-total",
    "report-nodes-operational",
    "report-nodes-attention",
    "report-nodes-unavailable",
    "report-nodes-observed",
  ]) {
    const elemento = document.querySelector<HTMLElement>(`#${id}`);
    if (elemento) {
      linhas.push([
        elemento.previousElementSibling?.textContent?.trim() || id,
        elemento.textContent?.trim() || "",
      ]);
    }
  }
  const conteudo = linhas
    .map((linha) =>
      linha
        .map((valor) => `"${String(valor).replace(/"/g, '""')}"`)
        .join(","),
    )
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob(["\uFEFF", conteudo], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "relatorio-packethub.csv";
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

filtrarTabelaPorBusca("#packet-search", "#packets-body");
filtrarTabelaPorBusca("#node-search", "#nodes-body");
filtrarNosPorStatus();

document.querySelector("#add-node")?.addEventListener("click", () => {
  recursoEditado = "nodes";
  idEditado = null;
  abrirFormulario("nodes");
});
document.querySelector<HTMLSelectElement>("#protocol-filter")?.addEventListener(
  "change",
  (evento) => {
    if (evento.currentTarget instanceof HTMLSelectElement) {
      filtrarPacotesPorProtocolo(evento.currentTarget.value);
    }
  },
);
document.querySelector("#export-packets")?.addEventListener("click", async () => {
  try {
    await exportarPacotesFiltrados();
  } catch (erro) {
    mostrarErro(erro);
  }
});
document.querySelector("#export-report")?.addEventListener("click", () => {
  try {
    exportarRelatorioCSV();
  } catch (erro) {
    mostrarErro(erro);
  }
});
document.querySelector("#dialog-close")?.addEventListener("click", () =>
  document.querySelector<HTMLDialogElement>("#record-dialog")?.close(),
);
document.querySelector("#dialog-cancel")?.addEventListener("click", () =>
  document.querySelector<HTMLDialogElement>("#record-dialog")?.close(),
);
document.querySelector("#record-form")?.addEventListener("submit", salvarRegistro);
document
  .querySelector("#capture-toggle")
  ?.addEventListener("click", alternarCaptura);

void iniciarAplicacao();