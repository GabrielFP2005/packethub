import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";

export async function criarAmbienteDeTeste(prefixo = "packethub-test-") {
  const diretorio = mkdtempSync(join(tmpdir(), prefixo));
  process.env.DATABASE_PATH = join(diretorio, "test.sqlite");
  process.env.DATABASE_URL = `file:${process.env.DATABASE_PATH}`;
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  process.env.TCPDUMP_ENABLED = "false";
  process.env.TCPDUMP_INTERFACES = "";

  execFileSync(process.execPath, ["scripts/migrate.mjs"], {
    cwd: process.cwd(),
    env: process.env,
  });

  // Importar só depois de definir o ambiente (o app lê as variáveis na importação).
  const [{ app }, { database }] = await Promise.all([
    import("../../dist/server/app.js"),
    import("../../dist/server/infrastructure/database.js"),
  ]);

  async function tokenDe(email, senha = "senha-secreta-42") {
    const credenciais = { email, password: senha };
    let resposta = await request(app).post("/api/auth/register").send(credenciais);
    if (resposta.status !== 201) {
      resposta = await request(app).post("/api/auth/login").send(credenciais);
    }
    return resposta.body.token;
  }

  async function encerrar() {
    await database.$disconnect();
    rmSync(diretorio, { recursive: true, force: true });
  }

  return { app, request, database, tokenDe, encerrar };
}