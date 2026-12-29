// Adaptado de OpenMausBot (Apache-2.0): electron/server-child-launch.mjs, filho com canal de mensagens.
// Roda no Node que vai junto do programa. O canal existe porque no Windows não há sinal que feche com calma.
import path from "node:path";
import { pathToFileURL } from "node:url";

try {
  const { iniciarServidor } = await import(pathToFileURL(path.join(process.argv[2], "servidor/index.js")).href);
  const servidor = await iniciarServidor();
  let saindo;
  const sair = () => (saindo ??= servidor.fechar().finally(() => process.exit(0)));
  process.on("message", (m) => { if (m === "sair") void sair(); });
  // O programa fechou ou caiu: o servidor não fica órfão.
  process.on("disconnect", sair);
  process.on("SIGTERM", sair);
  process.on("SIGINT", sair);
  process.send({ pronto: true, porta: servidor.porta, codigo: servidor.central.codigoInicial ?? null });
} catch (erro) {
  console.error(erro);
  process.send?.({ falha: String(erro?.message ?? erro) }, () => process.exit(1));
}
