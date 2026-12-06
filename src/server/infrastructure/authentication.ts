import {
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import jwt from "jsonwebtoken";
import { HttpError } from "../controllers/httpController.js";
import bcrypt from "bcryptjs";

const tamanhoHash = 64;

export type AuthUser = {
  id: string;
  email: string;
  authVersion?: number;
};

export type AuthClaims = AuthUser & {
  tokenId: string;
  expiresAt: number;
  authVersion: number;
};

export function obterJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new HttpError(
      503,
      "JWT_SECRET deve conter pelo menos 32 caracteres no ambiente do servidor.",
    );
  }
  return secret;
}

export async function gerarHashSenha(senha: string): Promise<string> {
  const hash = await bcrypt.hash(senha, 12);
  return `bcrypt$${hash}`;
}

export async function verificarSenha(
  senha: string,
  registro: string,
): Promise<boolean> {
  if (registro.startsWith("bcrypt$")) {
    return bcrypt.compare(senha, registro.slice("bcrypt$".length));
  }

  if (registro.startsWith("scrypt$")) {
    const [algoritmo, salt, hashHex, ...extras] = registro.split("$");
    if (
      algoritmo !== "scrypt" ||
      !salt ||
      !hashHex ||
      extras.length > 0 ||
      !/^[a-f0-9]{32}$/.test(salt) ||
      !/^[a-f0-9]{128}$/.test(hashHex)
    ) {
      return false;
    }
    const esperado = Buffer.from(hashHex, "hex");
    const recebido = (await scrypt(senha, salt, esperado.length)) as Buffer;
    return timingSafeEqual(recebido, esperado);
  } else {
    return bcrypt.compare(senha, registro);
  }
}

export function gerarJwt(usuario: AuthUser): string {
  return jwt.sign(
    { email: usuario.email, authVersion: usuario.authVersion ?? 0 },
    obterJwtSecret(),
    {
      algorithm: "HS256",
      expiresIn: "1h",
      issuer: "packethub",
      jwtid: randomUUID(),
      subject: usuario.id,
    },
  );
}

export function validarJwt(token: string): AuthClaims {
  let payload: string | jwt.JwtPayload;
  try {
    payload = jwt.verify(token, obterJwtSecret(), {
      algorithms: ["HS256"],
      issuer: "packethub",
    });
  } catch (erro) {
    if (
      erro instanceof Error &&
      ["JsonWebTokenError", "TokenExpiredError", "NotBeforeError"].includes(
        erro.name,
      )
    ) {
      throw new HttpError(401, "Token de autenticação inválido ou expirado.");
    }
    throw erro;
  }
  if (
    typeof payload === "string" ||
    typeof payload.sub !== "string" ||
    typeof payload.email !== "string" ||
    typeof payload.jti !== "string" ||
    typeof payload.exp !== "number"
  ) {
    throw new HttpError(401, "Token de autenticação inválido.");
  }
  const authVersion = payload.authVersion ?? 0;
  if (typeof authVersion !== "number" || !Number.isInteger(authVersion)) {
    throw new HttpError(401, "Token de autenticação inválido.");
  }
  return {
    id: payload.sub,
    email: payload.email,
    tokenId: payload.jti,
    expiresAt: payload.exp,
    authVersion,
  };
}

const scrypt = promisify(scryptCallback);
