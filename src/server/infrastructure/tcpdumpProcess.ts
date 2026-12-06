import {
  spawn,
  type ChildProcessByStdio,
} from "node:child_process";
import { networkInterfaces } from "node:os";
import type { Readable } from "node:stream";
import { atualizarCaptura, obterCaptura } from "../models/captureModel.js";
import {
  criarPacotes,
  limparPacotesDemonstrativos,
} from "../models/packetModel.js";
import type { Capture, NewPacket, Packet } from "../models/types.js";

const filtrosSugeridos = [
  { id: "", label: "Todo o tráfego" },
  { id: "tcp", label: "TCP" },
  { id: "udp", label: "UDP" },
  { id: "icmp or icmp6", label: "ICMP" },
  { id: "port 53", label: "DNS" },
] as const;

const limitePacotes = 1000;
const tamanhoMaximoFiltro = 512;
const tamanhoLotePacotes = 50;
const duracaoMaximaMs = 5 * 60 * 1000;
const duracaoParadaMs = 2000;

type TcpdumpChild = ChildProcessByStdio<null, Readable, Readable>;

type CapturaUsuario = {
  processo: TcpdumpChild | null;
  inicio: number | null;
  temporizadorLimite: ReturnType<typeof setTimeout> | null;
  totalPacotesCapturados: number;
  totalPacotesEnfileirados: number;
  pacotesPendentes: NewPacket[];
  filaPersistenciaPacotes: Promise<void>;
  finalizacaoCaptura: Promise<void> | null;
  limiteSolicitado: number;
  interfaceRede: string;
  filtro: string;
  comando: string;
};

const capturasPorUsuario = new Map<string, CapturaUsuario>();

function obterCapturaUsuario(userId: string): CapturaUsuario {
  let captura = capturasPorUsuario.get(userId);
  if (!captura) {
    captura = {
      processo: null,
      inicio: null,
      temporizadorLimite: null,
      totalPacotesCapturados: 0,
      totalPacotesEnfileirados: 0,
      pacotesPendentes: [],
      filaPersistenciaPacotes: Promise.resolve(),
      finalizacaoCaptura: null,
      limiteSolicitado: limitePacotes,
      interfaceRede: "",
      filtro: "all",
      comando: "tcpdump (desativado)",
    };
    capturasPorUsuario.set(userId, captura);
  }
  return captura;
}

function listarInterfacesPermitidas(): string[] {
  const disponiveis = networkInterfaces();
  return [...new Set((process.env.TCPDUMP_INTERFACES || "")
    .split(",")
    .map((interfaceRede) => interfaceRede.trim())
    .filter(
      (interfaceRede) =>
        interfaceRede !== "any" &&
        /^[a-zA-Z0-9_.:-]{1,15}$/.test(interfaceRede) &&
        Boolean(disponiveis[interfaceRede]),
    ))];
}

export function obterOpcoesCaptura() {
  const interfaces = listarInterfacesPermitidas();
  const enabled = process.env.TCPDUMP_ENABLED === "true" && interfaces.length > 0;

  return {
    enabled,
    interfaces: enabled ? interfaces : [],
    filters: filtrosSugeridos.map(({ id, label }) => ({ id, label })),
    message: enabled
      ? ""
      : "Captura desativada. Configure tcpdump e uma interface autorizada no servidor.",
  };
}

export function validarInterfaceCaptura(interfaceRede: string): boolean {
  const { enabled, interfaces } = obterOpcoesCaptura();
  return enabled && interfaces.includes(interfaceRede);
}

export function validarFiltroCaptura(filtro: string): boolean {
  return filtro.length <= tamanhoMaximoFiltro && !/[\u0000-\u001f\u007f]/.test(filtro);
}

export function validarLimitePacotesCaptura(limite: number): boolean {
  return Number.isInteger(limite) && limite >= 1 && limite <= limitePacotes;
}

export async function obterEstadoCaptura(userId: string): Promise<Capture> {
  const { processo, inicio } = obterCapturaUsuario(userId);
  if (!processo || inicio === null) {
    return {
      interface: "",
      command: "tcpdump (desativado)",
      duration: "00:00:00",
      filter: "all",
      active: false,
    };
  }
  const captura = obterCapturaUsuario(userId);
  return {
    interface: captura.interfaceRede,
    command: captura.comando,
    duration: formatarDuracao(Date.now() - inicio),
    filter: captura.filtro,
    active: true,
  };
}

export async function iniciarTcpdump(
  userId: string,
  interfaceRede: string,
  filtro: string,
  limite: number,
): Promise<Capture> {
  const capturaUsuario = obterCapturaUsuario(userId);
  const processo = capturaUsuario.processo;
  const finalizacaoExistente = capturaUsuario.finalizacaoCaptura;

  if (finalizacaoExistente) await finalizacaoExistente;
  if (!validarInterfaceCaptura(interfaceRede)) {
    throw new TcpdumpError("A captura não está habilitada para essa interface.");
  }
  if (!validarFiltroCaptura(filtro)) {
    throw new TcpdumpError("Expressão de filtro inválida.");
  }
  if (!validarLimitePacotesCaptura(limite)) {
    throw new TcpdumpError("O limite deve estar entre 1 e 1000 pacotes.");
  }
  if (processo) throw new TcpdumpError("Já existe uma captura em andamento.");

  const args = [
    "-n",
    "-l",
    "-tttt",
    "-i",
    interfaceRede,
    "-s",
    "96",
    "-c",
    String(limite),
    ...(filtro ? [filtro] : []),
  ];
  const executavel = process.env.TCPDUMP_PATH || "tcpdump";
  const processoNovo = spawn(executavel, args, {
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
  });

  capturaUsuario.processo = processoNovo;
  capturaUsuario.inicio = Date.now();
  capturaUsuario.totalPacotesCapturados = 0;
  capturaUsuario.totalPacotesEnfileirados = 0;
  capturaUsuario.pacotesPendentes = [];
  capturaUsuario.filaPersistenciaPacotes = Promise.resolve();
  capturaUsuario.finalizacaoCaptura = null;
  capturaUsuario.limiteSolicitado = limite;
  const expressaoVisivel = filtro ? ` ${JSON.stringify(filtro)}` : "";
  const command = `tcpdump -n -l -tttt -i ${interfaceRede} -s 96 -c ${limite}${expressaoVisivel}`;
  capturaUsuario.interfaceRede = interfaceRede;
  capturaUsuario.filtro = filtro;
  capturaUsuario.comando = command;
  lerSaidaTcpdump(processoNovo, userId);
  let inicializado = false;
  let mensagemErro = "";
  const pronto = new Promise<void>((resolve, reject) => {
    const temporizadorInicializacao = setTimeout(() => {
      reject(new TcpdumpError("tcpdump não confirmou o início da captura."));
    }, 5000);
    const confirmar = () => {
      if (inicializado) return;
      inicializado = true;
      clearTimeout(temporizadorInicializacao);
      resolve();
    };
    const falhar = (mensagem: string, filtroInvalido = false) => {
      if (inicializado) return;
      clearTimeout(temporizadorInicializacao);
      reject(filtroInvalido ? new TcpdumpFilterError(mensagem) : new TcpdumpError(mensagem));
    };
    processoNovo.once("spawn", () => {
      processoNovo.stderr.on("data", (parte: Buffer) => {
        const mensagem = parte.toString("utf8").trim();
        if (!mensagem) return;
        console.error("tcpdump:", mensagem);
        mensagemErro = `${mensagemErro}\n${mensagem}`.slice(-2000);
        if (/syntax error|can't parse filter|invalid filter/i.test(mensagemErro)) {
          falhar(`O tcpdump rejeitou a expressão de filtro: ${mensagem}`, true);
        } else if (/\blistening on\b/i.test(mensagemErro)) {
          confirmar();
        } else if (
          /permission denied|don't have permission|no such device|device not found/i.test(
            mensagemErro,
          )
        ) {
          falhar(`Não foi possível capturar nesta interface: ${mensagem}`);
        }
      });
    });
    processoNovo.once("error", (erro) => {
      if (inicializado) {
        console.error("Falha no processo tcpdump:", erro);
      } else {
        falhar(`Não foi possível iniciar tcpdump: ${erro.message}`);
      }
      void finalizarCaptura(processoNovo, userId).catch((erro) =>
        console.error("Não foi possível atualizar o estado da captura:", erro),
      );
    });
    processoNovo.once("close", (codigo, sinal) => {
      if (!inicializado) {
        falhar(
          mensagemErro ||
            `tcpdump encerrou durante a inicialização (código ${codigo ?? sinal ?? "desconhecido"}).`,
        );
      } else if (codigo !== 0 && sinal !== "SIGINT" && sinal !== "SIGTERM") {
        console.error(`tcpdump encerrou com código ${codigo ?? "desconhecido"}.`);
      }
      void finalizarCaptura(processoNovo, userId).catch((erro) =>
        console.error("Não foi possível atualizar o estado da captura:", erro),
      );
    });
  });

  try {
    await pronto;
  } catch (erro) {
    processoNovo.kill("SIGTERM");
    await finalizarCaptura(processoNovo, userId);
    throw erro;
  }

  if (
    processoNovo.exitCode !== null ||
    processoNovo.signalCode !== null ||
    capturaUsuario.processo !== processoNovo
  ) {
    await finalizarCaptura(processoNovo, userId);
    throw new TcpdumpError("tcpdump encerrou antes de iniciar a captura.");
  }

  await limparPacotesDemonstrativos();

  capturaUsuario.temporizadorLimite = setTimeout(() => {
    void pararTcpdump(userId).catch((erro) =>
      console.error("Não foi possível parar a captura:", erro),
    );
  }, duracaoMaximaMs);
  return {
    interface: interfaceRede,
    command: capturaUsuario.comando,
    duration: "00:00:00",
    filter: filtro,
    active: true,
  };
}

export async function pararTcpdump(userId: string): Promise<Capture> {
  const capturaUsuario = obterCapturaUsuario(userId);
  const { processo } = capturaUsuario;
  if (!processo) {
    if (capturaUsuario.finalizacaoCaptura) await capturaUsuario.finalizacaoCaptura;
    return {
      interface: "",
      command: "tcpdump (desativado)",
      duration: "00:00:00",
      filter: "all",
      active: false,
    };
  }

  const encerrado = new Promise<void>((resolve) => {
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const concluir = () => {
      if (temporizador) clearTimeout(temporizador);
      resolve();
    };
    processo.once("close", concluir);
    processo.kill("SIGINT");
    temporizador = setTimeout(() => {
      if (capturaUsuario.processo === processo) processo.kill("SIGTERM");
      concluir();
    }, duracaoParadaMs);
  });
  await encerrado;
  await capturaUsuario.filaPersistenciaPacotes;
  await finalizarCaptura(processo, userId);
  return {
    interface: "",
    command: "tcpdump (desativado)",
    duration: "00:00:00",
    filter: "all",
    active: false,
  };
}

function lerSaidaTcpdump(
  processo: TcpdumpChild,
  userId: string,
): void {
  let buffer = "";
  const descarregarLote = () => {
    const capturaUsuario = obterCapturaUsuario(userId);
    if (capturaUsuario.pacotesPendentes.length === 0) return;
    const lote = capturaUsuario.pacotesPendentes;
    capturaUsuario.pacotesPendentes = [];
    capturaUsuario.filaPersistenciaPacotes = capturaUsuario.filaPersistenciaPacotes
      .then(async () => {
        await criarPacotes(lote, userId);
        capturaUsuario.totalPacotesCapturados += lote.length;
        if (capturaUsuario.totalPacotesCapturados >= capturaUsuario.limiteSolicitado) {
          void pararTcpdump(userId).catch((erro) =>
            console.error("Não foi possível parar a captura:", erro),
          );
        }
      })
      .catch((erro: unknown) => {
        console.error("Não foi possível salvar metadados dos pacotes:", erro);
        void pararTcpdump(userId).catch((erro) =>
          console.error("Não foi possível parar a captura:", erro),
        );
      });
  };
  const processarLinha = (linha: string) => {
    const capturaUsuario = obterCapturaUsuario(userId);
    if (capturaUsuario.totalPacotesEnfileirados >= capturaUsuario.limiteSolicitado) return;
    const pacote = converterLinhaTcpdump(linha);
    if (!pacote) return;
    capturaUsuario.pacotesPendentes.push({ ...pacote, source: "capture" });
    capturaUsuario.totalPacotesEnfileirados += 1;
    if (
      capturaUsuario.pacotesPendentes.length >= tamanhoLotePacotes ||
      capturaUsuario.totalPacotesEnfileirados >= capturaUsuario.limiteSolicitado
    ) {
      descarregarLote();
    }
  };

  processo.stdout.setEncoding("utf8");
  processo.stdout.on("data", (parte: string) => {
    buffer += parte;
    if (buffer.length > 8192 && !buffer.includes("\n")) buffer = "";
    const linhas = buffer.split(/\r?\n/);
    buffer = linhas.pop() || "";
    for (const linha of linhas) processarLinha(linha);
  });
  processo.stdout.on("end", () => {
    if (buffer.trim()) processarLinha(buffer.trim());
    descarregarLote();
  });
}

export function converterLinhaTcpdump(linha: string): Omit<Packet, "id"> | null {
  const timestamp = linha.match(
    /^(?:\d{4}-\d{2}-\d{2}\s+)?(\d{2}:\d{2}:\d{2})(?:\.(\d+))?\s+/,
  );
  if (!timestamp) return null;

  const dados = linha.slice(timestamp[0].length);
  const fracao = (timestamp[2] || "").slice(0, 3).padEnd(3, "0");
  const time = `${timestamp[1]}.${fracao}`;
  const tamanho = dados.match(/\blength\s+(\d+)/i);
  const size = `${Number(tamanho?.[1] || 0)} B`;

  if (/^ARP\b/i.test(dados)) {
    const quemPossui = dados.match(/\bwho-has\s+([^\s,]+)/i);
    const diz = dados.match(/\btell\s+([^\s,]+)/i);
    if (quemPossui && diz) {
      return {
        time,
        src: diz[1],
        dst: quemPossui[1],
        protocol: "ARP",
        info: dados.includes("Request") ? "Who has request" : "ARP packet",
        size,
      };
    }
  }

  const separadorOrigem = dados.indexOf(" > ");
  const cabecalho = separadorOrigem < 0
    ? ""
    : dados.slice(0, separadorOrigem).trim();
  const separadorDestino = separadorOrigem < 0
    ? -1
    : dados.indexOf(": ", separadorOrigem + 3);
  const enderecoOrigem = cabecalho.replace(/^(?:IP6?|ARP)\s+/, "");
  const destino = separadorOrigem < 0
    ? ""
    : dados.slice(
        separadorOrigem + 3,
        separadorDestino < 0 ? undefined : separadorDestino,
      ).trim();
  const src = enderecoOrigem || "-";
  const dst = destino || "-";
  const detalhes = separadorDestino < 0
    ? dados
    : dados.slice(separadorDestino + 2);

  const portaSrc = src.match(/\.([0-9]+)$/)?.[1];
  const portaDst = dst.match(/\.([0-9]+)$/)?.[1];
  const ehDNS =
    portaSrc === "53" ||
    portaDst === "53" ||
    /\b(?:A|AAAA|PTR|MX|TXT|NS|SRV)\?\b/i.test(detalhes);
  const protocoloCabecalho =
    cabecalho.match(/^[A-Za-z][\w.-]*/)?.[0] ||
    dados.split(/[\s,]+/, 1)[0] ||
    "UNKNOWN";
  const protocolo =
    ehDNS ? "DNS"
    : /\bFlags\s+\[/.test(detalhes) ? "TCP"
    : /\bUDP\b/i.test(detalhes) ? "UDP"
    : /\bICMP6?\b/i.test(detalhes) ? "ICMP"
    : /\bHTTP\b/i.test(detalhes) ? "HTTP"
    : /^IP6?\s/.test(cabecalho) ? (cabecalho.startsWith("IP6 ") ? "IPv6" : "IP")
    : protocoloCabecalho;
  const protocoloTransporte = detalhes.match(/^([A-Za-z][\w.-]*)/);
  const protocoloExibido = (protocolo === "IP" || protocolo === "IPv6") &&
      protocoloTransporte &&
      !/^(?:length|id|tos|ttl|proto)$/i.test(protocoloTransporte[1])
    ? protocoloTransporte[1]
    : protocolo;
  const flags = detalhes.match(/Flags\s+(\[[^\]]+\])/);

  return {
    time,
    src,
    dst,
    protocol: protocoloExibido,
    info: flags ? `TCP ${flags[1]}` : detalhes,
    size,
  };
}

function finalizarCaptura(
  processo: TcpdumpChild,
  userId: string,
): Promise<void> {
  const capturaUsuario = obterCapturaUsuario(userId);
  if (capturaUsuario.processo !== processo) {
    return capturaUsuario.finalizacaoCaptura ?? Promise.resolve();
  }
  capturaUsuario.processo = null;
  if (capturaUsuario.temporizadorLimite) clearTimeout(capturaUsuario.temporizadorLimite);
  capturaUsuario.temporizadorLimite = null;
  const duracao =
    capturaUsuario.inicio === null
      ? "00:00:00"
      : formatarDuracao(Date.now() - capturaUsuario.inicio);
  capturaUsuario.inicio = null;
  capturaUsuario.finalizacaoCaptura = capturaUsuario.filaPersistenciaPacotes;
  capturaUsuario.interfaceRede = "";
  capturaUsuario.filtro = "all";
  capturaUsuario.comando = "tcpdump (desativado)";
  return capturaUsuario.finalizacaoCaptura;
}

function formatarDuracao(duracaoMs: number): string {
  const totalSegundos = Math.floor(duracaoMs / 1000);
  const horas = Math.floor(totalSegundos / 3600);
  const minutos = Math.floor((totalSegundos % 3600) / 60);
  const segundos = totalSegundos % 60;
  return [horas, minutos, segundos]
    .map((valor) => String(valor).padStart(2, "0"))
    .join(":");
}

export class TcpdumpError extends Error {}
export class TcpdumpFilterError extends TcpdumpError {}
