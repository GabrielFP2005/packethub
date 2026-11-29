import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { networkInterfaces } from "node:os";
import { createInterface } from "node:readline/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = join(root, ".env");
const examplePath = join(root, ".env.example");
const envWasCreated = !existsSync(envPath);

if (envWasCreated) copyFileSync(examplePath, envPath);

function readEnvValue(contents, key) {
  return contents
    .split(/\r?\n/)
    .find((line) => line.startsWith(`${key}=`))
    ?.slice(key.length + 1) ?? "";
}

function writeEnvValue(key, value) {
  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  const index = lines.findIndex((line) => line.startsWith(`${key}=`));
  const line = `${key}=${value}`;
  if (index < 0) lines.push(line);
  else lines[index] = line;
  writeFileSync(envPath, `${lines.join("\n").replace(/\n*$/, "")}\n`);
}

function hasNetworkAddress(name) {
  return (networkInterfaces()[name] ?? []).some((address) => !address.internal);
}

function detectInterface() {
  try {
    const routes = JSON.parse(
      execFileSync("ip", ["-j", "route", "get", "1.1.1.1"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }),
    );
    const routeInterface = routes[0]?.dev?.split("@", 1)[0];
    if (routeInterface && hasNetworkAddress(routeInterface)) return routeInterface;
  } catch {
    // Fall back to interfaces with assigned addresses if route lookup is unavailable.
  }

  return Object.keys(networkInterfaces()).find(
    (name) =>
      !/^(?:lo|docker|br-|veth|vbox|virbr)/.test(name) &&
      hasNetworkAddress(name),
  ) ?? "";
}

async function askTcpdumpEnabled(defaultValue) {
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    while (true) {
      const defaultOption = defaultValue ? "S/n" : "s/N";
      const answer = (await prompt.question(
        `Deseja habilitar a captura via tcpdump? [${defaultOption}]: `,
      )).trim().toLowerCase();
      if (!answer) return defaultValue;
      if (answer === "s") return true;
      if (answer === "n") return false;
      console.log("Digite s para sim ou n para não.");
    }
  } finally {
    prompt.close();
  }
}

const contents = readFileSync(envPath, "utf8");
let jwtSecret = readEnvValue(contents, "JWT_SECRET");
const generatedSecret = Buffer.byteLength(jwtSecret) < 32;
if (generatedSecret) {
  jwtSecret = randomBytes(32).toString("hex");
  writeEnvValue("JWT_SECRET", jwtSecret);
}

const configuredInterface = readEnvValue(contents, "TCPDUMP_INTERFACES")
  .split(",")
  .map((name) => name.trim())
  .find((name) => name && hasNetworkAddress(name));
const selectedInterface = configuredInterface || detectInterface();
if (selectedInterface && !configuredInterface) {
  writeEnvValue("TCPDUMP_INTERFACES", selectedInterface);
}

const currentTcpdumpEnabled = readEnvValue(
  readFileSync(envPath, "utf8"),
  "TCPDUMP_ENABLED",
) === "true";
const requestedTcpdumpEnabled = await askTcpdumpEnabled(currentTcpdumpEnabled);
const tcpdumpEnabled = requestedTcpdumpEnabled && Boolean(selectedInterface);
if (requestedTcpdumpEnabled && !selectedInterface) {
  console.log("Não foi possível habilitar: nenhuma interface de rede ativa foi detectada.");
}
writeEnvValue("TCPDUMP_ENABLED", tcpdumpEnabled ? "true" : "false");

console.log(envWasCreated ? "Arquivo .env criado." : "Arquivo .env encontrado.");
console.log(generatedSecret ? "JWT_SECRET gerado." : "JWT_SECRET existente preservado.");
console.log(
  selectedInterface
    ? `Interface de rede detectada: ${selectedInterface}.`
    : "Nenhuma interface de rede ativa detectada; TCPDUMP_INTERFACES não foi alterado.",
);
console.log(`Captura via tcpdump ${tcpdumpEnabled ? "habilitada" : "desativada"} no .env.`);