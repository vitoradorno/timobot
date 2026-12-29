// O fim da instalação (chamado pelo instalar.sh, já com o pacote conferido e aberto) e a desinstalação.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { abrirPacote, apontar, assentar, atualizar, versaoAtual } from "../../servidor/central/atualizacao.ts";
import { webDeVerdade } from "../../servidor/central/dominio-web.ts";
import { caminhoDaConfiguracao, caminhoDoRegistro, estaDentro, esperarSaude, gravarConfiguracao, lerConfiguracao, lugaresDaqui, servicoDaqui } from "../../servidor/central/servico.ts";
import { avisarSobreLinger, mostrarRegistroDaFalha } from "./ligar.mjs";
import { aqui, enderecoDeEntrada, PASTA_DO_PROGRAMA } from "./local.mjs";
import { andando, atencao, certo, confirmar, erro, escrever, interativo, negrito, nota, perguntar, Recado, titulo } from "./tela.mjs";

const MARCA = "# Criado pelo instalador do Timobot.";
const casa = () => process.env.HOME || os.homedir();
const atalho = () => path.join(casa(), ".local/bin/timobot");

const citar = (v) => `'${v.replace(/'/g, "'\\''")}'`;

function criarComando(lugares) {
  const arquivo = atalho();
  if (fs.existsSync(arquivo) && !fs.readFileSync(arquivo, "utf8").includes(MARCA)) {
    atencao(`Já existe um comando em ${arquivo}. Ele foi guardado como timobot.antes`);
    fs.renameSync(arquivo, `${arquivo}.antes`);
  }
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.rmSync(arquivo, { force: true });
  fs.writeFileSync(
    arquivo,
    `#!/bin/sh\n${MARCA}\nexport TIMOBOT_APP=${citar(lugares.pastaApp)}\nexec ${citar(lugares.node)} --disable-warning=ExperimentalWarning ${citar(path.join(lugares.pastaApp, "atual/bin/timobot.mjs"))} "$@"\n`,
    { mode: 0o755 },
  );
}

const portaOcupada = (porta) =>
  new Promise((ok) => {
    const s = net.createServer();
    s.once("error", () => ok(true));
    s.listen(porta, "127.0.0.1", () => s.close(() => ok(false)));
  });

export async function instalar(argumentos) {
  const de = argumentos.valor("--de") ?? PASTA_DO_PROGRAMA;
  const inicial = lugaresDaqui();
  const porta = Number(argumentos.valor("--porta") ?? inicial.porta);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) throw new Recado("A porta vai de 1 a 65535.");
  const lugares = { ...inicial, porta, node: process.execPath };
  const servico = servicoDaqui(lugares);
  const jaTinha = versaoAtual(lugares.pastaApp);
  const misturadas = estaDentro(lugares.pastaDados, lugares.pastaApp) || estaDentro(lugares.pastaApp, lugares.pastaDados);
  if (misturadas && (!jaTinha || process.env.TIMOBOT_DADOS)) {
    throw new Recado("A pasta dos dados (TIMOBOT_DADOS) não pode ficar dentro da pasta do programa, nem o contrário. Escolha outra.");
  }

  if (!(jaTinha && servico.ligado()) && (await portaOcupada(porta))) {
    throw new Recado(`A porta ${porta} já está em uso nesta máquina. Rode de novo com --porta ${porta + 1}.`);
  }

  fs.mkdirSync(lugares.pastaApp, { recursive: true, mode: 0o700 });
  const config = { ...lerConfiguracao(lugares.pastaApp), TIMOBOT_PORTA: String(porta), TIMOBOT_NODE: process.execPath };
  if (process.env.TIMOBOT_DADOS) config.TIMOBOT_DADOS = lugares.pastaDados;
  if (process.env.TIMOBOT_NOME_DO_SERVICO) config.TIMOBOT_NOME_DO_SERVICO = lugares.nomeDoServico;
  if (process.env.TIMOBOT_REPOSITORIO?.trim()) config.TIMOBOT_REPOSITORIO = process.env.TIMOBOT_REPOSITORIO.trim();

  const limiteMs = Number(process.env.TIMOBOT_ESPERA_MS) || 90_000;
  if (jaTinha) {
    gravarConfiguracao(lugares.pastaApp, config);
    criarComando(lugares);
    servico.instalar();
    const feito = await atualizar({ lugares, servico, pacote: de, avisar: andando, limiteMs });
    if (feito.consertou) certo(`Programa consertado (${feito.para})`);
    else certo(feito.mudou ? `Atualizado: ${feito.de} → ${feito.para}` : `A versão ${feito.para} já estava instalada`);
  } else {
    andando("Instalando");
    const nova = assentar(abrirPacote(de, lugares.pastaApp), lugares.pastaApp);
    apontar(lugares.pastaApp, "atual", nova.pasta);
    gravarConfiguracao(lugares.pastaApp, config);
    criarComando(lugares);
    servico.instalar();
  }

  andando("Ligando");
  servico.ligar();
  const versao = versaoAtual(lugares.pastaApp).versao;
  if ((await esperarSaude(porta, { versao, limiteMs })) === null) {
    erro("Instalado, mas não respondeu.");
    mostrarRegistroDaFalha(lugares);
    process.exitCode = 1;
    return;
  }

  titulo(`Timobot ${versao} instalado`);
  certo(`Abra ${negrito(enderecoDeEntrada(lugares))}`);
  if (servico.tipo === "solto") atencao("Esta máquina não tem serviço do sistema: depois de reiniciar, rode timobot ligar.");
  avisarSobreLinger(servico);
  if (!(process.env.PATH ?? "").split(path.delimiter).includes(path.dirname(atalho()))) {
    atencao(`Para usar o comando timobot, abra um terminal novo ou use ${atalho()}`);
  }
  escrever();
  nota("timobot estado   como está");
  nota("timobot abrir    abrir no navegador");
  nota("timobot ajuda    todos os comandos");
  nota(`registro em ${caminhoDoRegistro(lugares)}`);
}

async function desligarEndereco(lugares) {
  const banco = path.join(lugares.pastaDados, "central.db");
  if (!fs.existsSync(banco)) return;
  const { DatabaseSync } = await import("node:sqlite");
  let usava = false;
  try {
    const db = new DatabaseSync(banco, { readOnly: true });
    const ler = (chave) => db.prepare("SELECT valor FROM instalacao WHERE chave = ?").get(chave)?.valor;
    const codigo = ler("codigo");
    usava = Boolean(ler("endereco_pedido"));
    db.close();
    if (!codigo) return;
    const web = webDeVerdade({ pastaDados: lugares.pastaDados, codigo, portaDoApp: () => lugares.porta });
    await web.desligar();
    if (!(await web.ligado()) && (!usava || (await web.disponivel()))) return;
  } catch {
    if (!usava) return;
  }
  atencao("Não consegui desligar o contêiner do endereço próprio. Veja em: docker ps");
}

export async function desinstalar(argumentos) {
  const { lugares, servico, instalada } = aqui();
  if (!instalada) throw new Recado("Não há Timobot instalado nesta conta.");
  const perigosas = [path.resolve(casa()), path.parse(casa()).root];
  if (perigosas.includes(path.resolve(lugares.pastaApp))) throw new Recado("A pasta do programa aponta para um lugar que não apago.");

  titulo("Desinstalar o Timobot");
  if (!(await confirmar("Tirar o programa desta máquina?", { sim: argumentos.tem("--sim") }))) {
    if (!interativo()) throw new Recado("Para confirmar sem terminal, use --sim.");
    return nota("Nada mudou.");
  }
  let apagarDados = argumentos.tem("--apagar-dados") && argumentos.tem("--sim");
  if (!apagarDados && interativo() && !argumentos.tem("--sim")) {
    nota(`Conversas, bots e cópias de segurança estão em ${lugares.pastaDados}`);
    apagarDados = (await perguntar('Para apagar tudo isso também, escreva "apagar" (Enter mantém):')) === "apagar";
  }
  if (apagarDados && perigosas.includes(path.resolve(lugares.pastaDados))) throw new Recado("A pasta de dados aponta para um lugar que não apago.");
  if (!apagarDados && estaDentro(lugares.pastaDados, lugares.pastaApp)) {
    throw new Recado(
      `Os seus dados estão dentro da pasta do programa (${lugares.pastaDados}), e tirar o programa apagaria tudo. Não mexi em nada.\n` +
        `  Rode timobot desligar, mova essa pasta para fora, troque TIMOBOT_DADOS em ${caminhoDaConfiguracao(lugares)} e desinstale de novo.`,
    );
  }

  servico.remover();
  // Antes de apagar os dados: é o banco que diz o nome dos contêineres do HTTPS e do túnel.
  await desligarEndereco(lugares);
  if (fs.existsSync(atalho()) && fs.readFileSync(atalho(), "utf8").includes(MARCA)) fs.rmSync(atalho());
  if (apagarDados) fs.rmSync(lugares.pastaDados, { recursive: true, force: true });
  fs.rmSync(lugares.pastaApp, { recursive: true, force: true });
  certo("Programa removido");
  if (apagarDados) certo("Dados apagados");
  else nota(`Os seus dados continuam em ${lugares.pastaDados}. Instalar de novo traz tudo de volta.`);
}
