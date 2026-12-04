import { Router } from "express";
import swaggerUi from "swagger-ui-express";
import { openapi } from "../docs/openapi.js";

export const docsRouter = Router();

/** O documento cru, para ferramentas: Insomnia, Postman, geradores de cliente. */
docsRouter.get("/openapi.json", (_request, response) => {
  response.json(openapi);
});

/**
 * A interface navegável, para pessoas. Fica desligada em produção: /docs
 * entrega a lista completa de endpoints a quem encontrar a URL.
 * (/openapi.json continua disponível; proteja-o também se a API for pública.)
 */
if (process.env.NODE_ENV !== "production") {
  docsRouter.use(
    "/docs",
    swaggerUi.serve,
    swaggerUi.setup(openapi, { customSiteTitle: "PacketHub API" }),
  );
}