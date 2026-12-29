import path from "node:path";
import { fileURLToPath } from "node:url";
import { carregarConfig, type ConfigServidor } from "../config.ts";
import { Central } from "./central.ts";
import { ErroDaCentral, fusoDaTela } from "./comum.ts";

/**
 * Para quando ninguém consegue entrar. Quem roda isto já lê os dados da máquina, então não pede senha. Funciona com o
 * servidor ligado ou desligado.
 */
async function comCentral<T>(sobrepor: Partial<ConfigServidor> | undefined, fazer: (central: Central) => T): Promise<T> {
  const config = carregarConfig(sobrepor);
  const central = new Central(config, () => config.porta);
  try {
    return fazer(central);
  } finally {
    await central.fechar();
  }
}

export function criarLinkDeSenha(email: string, sobrepor?: Partial<ConfigServidor>): Promise<{ endereco: string; expiraEm: string }> {
  return comCentral(sobrepor, (central) => {
    const conta = central.contas.porEmail(email.trim().toLowerCase());
    if (!conta) throw new ErroDaCentral(404, `Não existe conta com o e-mail ${email}.`);
    return central.criarLinkDeSenha(conta.id, null);
  });
}

export function listarContas(
  sobrepor?: Partial<ConfigServidor>,
): Promise<Array<{ nome: string; email: string; administra: boolean; suspensa: boolean; vistaEm: string | null }>> {
  return comCentral(sobrepor, (central) =>
    central.contas.listar().map(({ nome, email, administraInstalacao, suspensa, vistaEm }) => ({
      nome, email, administra: administraInstalacao, suspensa, vistaEm,
    })),
  );
}

async function executar([comando, ...resto]: string[]): Promise<void> {
  if (comando === "contas") {
    for (const c of await listarContas()) {
      console.log(`${c.email}  ${c.nome}${c.administra ? "  (administra)" : ""}${c.suspensa ? "  (suspensa)" : ""}`);
    }
    return;
  }
  if (comando === "link-de-senha" && resto[0]) {
    const { endereco, expiraEm } = await criarLinkDeSenha(resto[0]);
    const ate = new Date(expiraEm).toLocaleString("pt-BR", { timeZone: fusoDaTela(), dateStyle: "short", timeStyle: "short" });
    console.log(`Abra este endereço para escolher uma senha nova:\n\n  ${endereco}\n\nVale uma vez, até ${ate}.`);
    return;
  }
  console.log("Use:\n  contas                    mostra quem tem conta\n  link-de-senha <e-mail>    cria um endereço para escolher uma senha nova");
  process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  executar(process.argv.slice(2)).catch((erro: unknown) => {
    console.error(erro instanceof Error ? erro.message : erro);
    process.exit(1);
  });
}
