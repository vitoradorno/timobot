// contas, link-de-senha e computador preparar.
import { Central } from "../../servidor/central/central.ts";
import { criarLinkDeSenha, listarContas } from "../../servidor/central/comandos.ts";
import { fusoDaTela } from "../../servidor/central/comum.ts";
import { criarGerenciadorDeCaixas } from "../../servidor/computador/caixa/indice.ts";
import { carregarConfig } from "../../servidor/config.ts";
import { aqui, lerCentral } from "./local.mjs";
import { andando, certo, erro, escrever, nota, quando, Recado, titulo } from "./tela.mjs";

function exigirDados(lugares) {
  if (!lerCentral(lugares.pastaDados).temBanco) throw new Recado("Este Timobot ainda não tem contas. Abra e crie a primeira:  timobot abrir");
  return { pastaDados: lugares.pastaDados, porta: lugares.porta };
}

export async function contas() {
  const { lugares } = aqui();
  const lista = await listarContas(exigirDados(lugares));
  if (!lista.length) return nota("Nenhuma conta ainda.  timobot abrir");
  titulo(lista.length === 1 ? "1 conta" : `${lista.length} contas`);
  for (const c of lista) {
    const marcas = [c.administra && "administra", c.suspensa && "suspensa", c.vistaEm && `visto ${quando(c.vistaEm)}`].filter(Boolean).join(" · ");
    escrever(`  ${c.email}`);
    nota(`${c.nome}${marcas ? ` · ${marcas}` : ""}`);
  }
}

export async function linkDeSenha(argumentos) {
  const { lugares } = aqui();
  const [email] = argumentos.soltos;
  if (!email) throw new Recado("Diga o e-mail: timobot link-de-senha pessoa@empresa.com.br");
  const { endereco, expiraEm } = await criarLinkDeSenha(email, exigirDados(lugares));
  const ate = new Date(expiraEm).toLocaleString("pt-BR", { timeZone: fusoDaTela(), dateStyle: "short", timeStyle: "short" });
  titulo("Abra este endereço para escolher uma senha nova");
  escrever(`\n  ${endereco}\n`);
  nota(`Vale uma vez, até ${ate}.`);
}

export async function computador(argumentos) {
  if (argumentos.soltos[0] !== "preparar") throw new Recado("Use: timobot computador preparar");
  const { lugares } = aqui();
  const config = carregarConfig({ pastaDados: lugares.pastaDados, porta: lugares.porta });
  const central = new Central(config, () => lugares.porta);
  const caixas = criarGerenciadorDeCaixas(central.codigoDaInstalacao);
  try {
    await caixas.verificar();
    const { situacao } = caixas.estado();
    if (situacao === "sem_docker") throw new Recado("Falta o Docker. Instale em https://docs.docker.com/engine/install/ e rode de novo.");
    if (situacao === "pronta") return certo("O computador dos bots já está pronto");
    andando("Preparando o computador dos bots. A primeira vez leva alguns minutos.");
    let ultimo = "";
    caixas.aoMudar((estado) => {
      if (estado.passo && estado.passo !== ultimo) andando((ultimo = estado.passo));
    });
    await caixas.preparar();
    const fim = caixas.estado();
    if (fim.situacao === "pronta") return certo("Pronto");
    erro(fim.texto);
    process.exitCode = 1;
  } finally {
    await central.fechar();
  }
}
