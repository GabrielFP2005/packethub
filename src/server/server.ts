import "dotenv/config";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { app } from "./app.js";
import { aplicarLimiteArmazenamentoPacotes } from "./models/packetModel.js";

const port = Number(process.env.PORT || 8080);
const server = createServer(app);

await aplicarLimiteArmazenamentoPacotes();

server.listen(port, "0.0.0.0", () => {
  const addresses = Object.values(networkInterfaces())
    .flatMap((interfaceAddresses) => interfaceAddresses ?? [])
    .filter((address) => address.family === "IPv4" && !address.internal);

  console.log("PacketHub disponível em:");
  console.log(`  http://localhost:${port}`);
  for (const address of addresses) {
    console.log(`  http://${address.address}:${port}`);
  }
});

server.on("error", (erro) => {
  console.error("Não foi possível iniciar o servidor:", erro);
  process.exitCode = 1;
});
