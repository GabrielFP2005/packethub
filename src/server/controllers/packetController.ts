import type { Request, Response } from "express";
import {
  atualizarPacote,
  criarPacote,
  excluirPacote,
  listarPacotes,
  listarPacotesPaginados,
  obterPacote,
} from "../models/packetModel.js";
import type { NewPacket } from "../models/types.js";
import {
  HttpError,
  lerJson,
  metodoNaoPermitido,
  responderJson,
  validarCampos,
} from "./httpController.js";

const camposPacote = ["time", "src", "dst", "protocol", "info", "size", "dropped"];
const camposObrigatorios = camposPacote.slice(0, 6);

export async function controlarPacotes(
  request: Request,
  response: Response,
  id: string | null,
  url: URL,
): Promise<void> {
  const userId = response.locals.authUser.id;

  if (request.method === "GET") {
    const pacote = id ? await obterPacote(id, userId) : null;
    if (id && !pacote) throw new HttpError(404, "Pacote não encontrado.");
    if (!id && url.searchParams.has("length")) {
      const inteiroOuPadrao = (valor: string | null, padrao: number) => {
        const numero = Number(valor);
        return Number.isSafeInteger(numero) && numero >= 0 ? numero : padrao;
      };
      const pagina = await listarPacotesPaginados({
        start: inteiroOuPadrao(url.searchParams.get("start"), 0),
        length: inteiroOuPadrao(url.searchParams.get("length"), 25),
        protocol: url.searchParams.get("protocol") || undefined,
        search: url.searchParams.get("search") || undefined,
        orderBy: url.searchParams.get("orderBy") || undefined,
        direction: url.searchParams.get("direction") === "asc" ? "asc" : "desc",
        userId,
      });
      responderJson(response, 200, {
        draw: inteiroOuPadrao(url.searchParams.get("draw"), 0),
        ...pagina,
      });
      return;
    }
    responderJson(
      response,
      200,
      id
        ? pacote
        : await listarPacotes(url.searchParams.get("protocol") || "", userId),
    );
    return;
  }
  if (request.method === "POST" && !id) {
    const dados = validarCampos(
      await lerJson(request),
      camposObrigatorios,
      camposPacote,
      ["dropped"],
      ["info"],
    ) as unknown as NewPacket;
    responderJson(
      response,
      201,
      await criarPacote(dados, response.locals.authUser.id),
    );
    return;
  }
  if (request.method === "PATCH" && id) {
    const alteracoes = validarCampos(
      await lerJson(request),
      [],
      camposPacote,
      ["dropped"],
      ["info"],
    ) as Partial<NewPacket>;
    const pacote = await atualizarPacote(id, alteracoes, userId);
    if (!pacote) throw new HttpError(404, "Pacote não encontrado.");
    responderJson(response, 200, pacote);
    return;
  }
  if (request.method === "DELETE" && id) {
    if (!(await excluirPacote(id, userId))) throw new HttpError(404, "Pacote não encontrado.");
    responderJson(response, 200, {});
    return;
  }
  metodoNaoPermitido("GET, POST, PATCH, DELETE");
}
