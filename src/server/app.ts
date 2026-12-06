import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { responderErroApi } from "./controllers/httpController.js";
import { apiRouter } from "./routes/apiRoutes.js";
import { docsRouter } from "./routes/docsRouter.js";
import { servirArquivoEstático } from "./staticFiles.js";


export const app = express();
app.disable("x-powered-by");
app.set("trust proxy", process.env.TRUST_PROXY === "true");
app.use(helmet({ crossOriginEmbedderPolicy: false, contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Muitas tentativas. Aguarde alguns minutos." },
});

app.use("/api/auth/register", authLimiter);
app.use("/api/auth/login", authLimiter);
app.use("/api", apiRouter);
app.use(docsRouter);
app.use(servirArquivoEstático);
app.use(responderErroApi);
