#!/usr/bin/env node
// O comando `timobot`. Cada assunto em `cli/`; aqui só se escolhe.
import { escrever, erro, negrito, Recado } from "./cli/tela.mjs";

const COMANDOS = {
  abrir: ["ligar.mjs", "abrir"],
  estado: ["ligar.mjs", "estado"],
  ligar: ["ligar.mjs", "ligar"],
  desligar: ["ligar.mjs", "desligar"],
  reiniciar: ["ligar.mjs", "reiniciar"],
  registro: ["ligar.mjs", "registro"],
  copia: ["dados.mjs", "copia"],
  atualizar: ["dados.mjs", "atualizar"],
  voltar: ["dados.mjs", "voltar"],
  dominio: ["dominio.mjs", "dominio"],
  contas: ["pessoas.mjs", "contas"],
  "link-de-senha": ["pessoas.mjs", "linkDeSenha"],
  computador: ["pessoas.mjs", "computador"],
  conferir: ["diagnostico.mjs", "conferir"],
  diagnostico: ["diagnostico.mjs", "diagnostico"],
  desinstalar: ["instalar.mjs", "desinstalar"],
  instalar: ["instalar.mjs", "instalar"],
};

const AJUDA = [
  ["Todo dia", [["abrir", "abre o Timobot no navegador"], ["estado", "mostra se está tudo bem"], ["ligar · desligar · reiniciar", ""], ["registro", "o que o programa anotou (--seguir)"]]],
  ["Seus dados", [["copia criar", "faz uma cópia de segurança (--senha)"], ["copia listar", "mostra as cópias guardadas"], ["copia restaurar <número>", "volta uma cópia"]]],
  ["Versão", [["atualizar <arquivo.tgz>", "instala a versão nova, com volta automática"], ["voltar", "volta para a versão anterior"], ["desinstalar", "tira o programa; os dados ficam"]]],
  ["Pessoas e acesso", [["contas", "quem tem conta"], ["link-de-senha <e-mail>", "para quem esqueceu a senha"], ["dominio <nome>", "usar o seu endereço com HTTPS (--tunel)"], ["dominio desligar", ""]]],
  ["Ajuda", [["conferir", "confere tudo e diz o que fazer"], ["computador preparar", "prepara o computador dos bots"], ["diagnostico", "o que mandar a quem ajuda, sem segredos"]]],
];

function ajuda() {
  escrever(`\n${negrito("timobot")} <comando>`);
  for (const [grupo, linhas] of AJUDA) {
    escrever(`\n${negrito(grupo)}`);
    for (const [comando, texto] of linhas) escrever(`  ${comando.padEnd(27)}${texto}`);
  }
  escrever();
}

/** `--nome valor`, `--marca` e o que sobra, na ordem. */
export function lerArgumentos(lista) {
  const comValor = new Set(["--pacote", "--porta", "--de", "--esperar", "-n"]);
  const soltos = [];
  const valores = new Map();
  for (let i = 0; i < lista.length; i++) {
    if (comValor.has(lista[i])) valores.set(lista[i], lista[++i]);
    else if (lista[i].startsWith("-")) valores.set(lista[i], true);
    else soltos.push(lista[i]);
  }
  return { soltos, tem: (nome) => valores.has(nome), valor: (nome) => (typeof valores.get(nome) === "string" ? valores.get(nome) : undefined) };
}

async function principal([nome = "ajuda", ...resto]) {
  if (["ajuda", "--ajuda", "-h", "--help"].includes(nome)) return ajuda();
  if (nome === "--versao" || nome === "versao") {
    const { aqui } = await import("./cli/local.mjs");
    return escrever(aqui().versao);
  }
  const comando = Object.hasOwn(COMANDOS, nome) ? COMANDOS[nome] : null;
  if (!comando) {
    erro(`Não conheço "${nome}".`);
    ajuda();
    process.exitCode = 1;
    return;
  }
  if (nome !== "instalar" && process.getuid?.() === 0 && process.env.TIMOBOT_PERMITIR_ROOT !== "1") {
    throw new Recado("Não rode o Timobot como root. Use a sua conta, sem sudo.");
  }
  const [arquivo, funcao] = comando;
  const modulo = await import(`./cli/${arquivo}`);
  await modulo[funcao](lerArgumentos(resto));
}

principal(process.argv.slice(2)).catch((falha) => {
  if (falha instanceof Recado || process.env.TIMOBOT_DEPURAR !== "1") {
    const [primeira, ...resto] = String(falha?.message ?? falha).split("\n");
    erro(primeira);
    for (const linha of resto) escrever(`    ${linha.trim()}`);
  } else {
    console.error(falha);
  }
  process.exit(1);
});
