// Atualizar com pacotes de mentira (um servidor que só responde a saúde) e sem serviço do sistema.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, describe, it } from "node:test";
import { conferenciaDe } from "../ferramentas/pacote.mjs";
import { apontar, atualizar, planejarVolta, versaoAnterior, versaoAtual, voltar } from "../servidor/central/atualizacao.ts";
import { listarCopias } from "../servidor/central/copias.ts";
import type { Lugares, Servico } from "../servidor/central/servico.ts";
import { pastaTemporaria, portaLivre } from "./apoio/instalar.ts";
import { noWindows } from "./apoio/programa.ts";

// No Windows quem instala e atualiza é o aplicativo de computador, sem o atalho `atual`.
const skip = noWindows && "a troca pelo atalho é do Linux e do Mac";

const trabalho = pastaTemporaria("atualizacao");
after(() => fs.rmSync(trabalho, { recursive: true, force: true }));

/** `quebrada`: sai antes de responder, então não passa no ensaio. */
function pacote(pasta: string, versao: string, quebrada = false): string {
  fs.mkdirSync(path.join(pasta, "servidor"), { recursive: true });
  fs.writeFileSync(path.join(pasta, "package.json"), JSON.stringify({ name: "timobot", version: versao, type: "module" }));
  fs.writeFileSync(
    path.join(pasta, "servidor/index.js"),
    quebrada
      ? "process.exit(1);"
      : `import http from "node:http";
         http.createServer((_, r) => r.end(JSON.stringify({ ok: true, versao: "${versao}" }))).listen(process.env.TIMOBOT_PORTA, "127.0.0.1");`,
  );
  fs.writeFileSync(path.join(pasta, "conferencia.sha256"), conferenciaDe(pasta));
  return pasta;
}

/** Liga o que o atalho aponta; "ligado" só enquanto o processo existe. */
const filhos = new Set<ChildProcess>();
function servicoDeMentira(l: Lugares): Servico {
  let filho: ChildProcess | null = null;
  const desligar = () => {
    filho?.kill("SIGKILL");
    filho = null;
  };
  const ligar = () => {
    desligar();
    filho = spawn(l.node, ["servidor/index.js"], { cwd: path.join(l.pastaApp, "atual"), env: { TIMOBOT_PORTA: String(l.porta) }, stdio: "ignore" });
    filhos.add(filho);
  };
  return { tipo: "solto", instalar() {}, ligar, desligar, reiniciar: ligar, ligado: () => filho !== null, remover: desligar };
}
after(() => filhos.forEach((f) => f.kill("SIGKILL")));

async function instalacao(nome: string) {
  const raiz = path.join(trabalho, nome);
  const pastaApp = path.join(raiz, "app");
  const pastaDados = path.join(raiz, "dados");
  fs.mkdirSync(pastaDados, { recursive: true });
  const db = new DatabaseSync(path.join(pastaDados, "central.db"));
  db.exec("CREATE TABLE t (n INTEGER); PRAGMA user_version = 1");
  db.close();
  apontar(pacote(path.join(pastaApp, "1.0.0"), "1.0.0") && pastaApp, "atual", path.join(pastaApp, "1.0.0"));
  const lugares: Lugares = { pastaApp, pastaDados, porta: await portaLivre(), node: process.execPath, nomeDoServico: "oficina" };
  const servico = servicoDeMentira(lugares);
  const trocar = (de: string) => atualizar({ lugares, servico, pacote: de, avisar: () => {}, limiteMs: 15_000 });
  return { raiz, lugares, trocar };
}

describe("o computador dos bots na troca", { skip }, () => {
  const roteiro = `import fs from "node:fs";
    fs.writeFileSync(process.env.ANOTAR, process.argv[2] + " " + fs.realpathSync(process.env.ATUAL));
    console.log("Computador dos bots: Navegador");
    process.exit(1);`;

  it("monta antes de trocar; se o Docker falhar, avisa e atualiza assim mesmo", async () => {
    const { raiz, lugares } = await instalacao("computador");
    const db = new DatabaseSync(path.join(lugares.pastaDados, "central.db"));
    db.exec("CREATE TABLE instalacao (chave TEXT PRIMARY KEY, valor TEXT); INSERT INTO instalacao VALUES ('codigo', 'abc123')");
    db.close();
    const nova = path.join(raiz, "p2");
    pacote(nova, "2.0.0");
    fs.mkdirSync(path.join(nova, "servidor/computador/caixa"), { recursive: true });
    fs.writeFileSync(path.join(nova, "servidor/computador/caixa/preparar-antes.js"), roteiro);
    fs.writeFileSync(path.join(nova, "conferencia.sha256"), conferenciaDe(nova));
    const anotado = path.join(raiz, "anotado.txt");
    process.env.ANOTAR = anotado;
    process.env.ATUAL = path.join(lugares.pastaApp, "atual");
    const frases: string[] = [];
    try {
      const feito = await atualizar({ lugares, servico: servicoDeMentira(lugares), pacote: nova, avisar: (f) => frases.push(f), limiteMs: 15_000 });
      assert.equal(feito.para, "2.0.0");
    } finally {
      delete process.env.ANOTAR;
      delete process.env.ATUAL;
    }
    assert.equal(fs.readFileSync(anotado, "utf8"), `abc123 ${fs.realpathSync(path.join(lugares.pastaApp, "1.0.0"))}`);
    assert.match(frases.join("\n"), /Computador dos bots: Navegador[\s\S]*Não consegui preparar[\s\S]*Trocando de versão/);
  });
});

describe("atualizar", { skip }, () => {
  it("três tentativas que não ligam não empurram para fora a cópia de que a volta precisa", async () => {
    const { raiz, lugares, trocar } = await instalacao("volta");
    await trocar(pacote(path.join(raiz, "p2"), "2.0.0"));
    const db = new DatabaseSync(path.join(lugares.pastaDados, "central.db"));
    db.exec("PRAGMA user_version = 2");
    db.close();
    const ruim = pacote(path.join(raiz, "p3"), "3.0.0", true);
    for (let i = 0; i < 3; i++) await assert.rejects(trocar(ruim), /não ligou no ensaio/);
    assert.equal(planejarVolta(lugares).precisaRestaurar, true);
    assert.equal(listarCopias(lugares.pastaDados).length, 1, "os retratos do ensaio não ficam");
  });

  it("o mesmo pacote repõe o programa que ficou incompleto, sem trocar a versão de volta", async () => {
    const { raiz, lugares, trocar } = await instalacao("conserto");
    const dois = pacote(path.join(raiz, "p2"), "2.0.0");
    await trocar(dois);
    fs.rmSync(path.join(versaoAtual(lugares.pastaApp)!.pasta, "servidor/index.js"));
    const feito = await trocar(dois);
    assert.equal(feito.consertou, true);
    assert.ok(fs.existsSync(path.join(versaoAtual(lugares.pastaApp)!.pasta, "servidor/index.js")));
    assert.equal(versaoAnterior(lugares.pastaApp)!.versao, "1.0.0");
    assert.equal((await trocar(dois)).mudou, false);
  });
});

describe("proteção da troca de versão", { skip }, () => {
  it("recusa um segundo comando enquanto o primeiro ensaia e libera depois", async () => {
    const { raiz, lugares, trocar } = await instalacao("simultanea");
    const primeira = trocar(pacote(path.join(raiz, "p2"), "2.0.0"));
    const segunda = trocar(path.join(lugares.pastaApp, "1.0.0"));
    const [a, b] = await Promise.allSettled([primeira, segunda]);
    assert.equal(a.status, "fulfilled");
    assert.ok(b.status === "rejected" && /em andamento/.test(b.reason.message));
    assert.equal((await trocar(path.join(raiz, "p2"))).mudou, false);
  });

  it("não desliga o serviço quando não consegue ler o registro da volta", async () => {
    const { raiz, lugares } = await instalacao("anotacao");
    fs.mkdirSync(path.join(lugares.pastaApp, "anterior.json"));
    let ligado = true;
    const servico = { ...servicoDeMentira(lugares), ligado: () => ligado, desligar: () => { ligado = false; } };
    await assert.rejects(atualizar({ lugares, servico, pacote: pacote(path.join(raiz,"p2"),"2.0.0"), avisar() {} }), /EISDIR/);
    assert.ok(ligado);
  });

  it("a falha ao gravar o andamento não interrompe a volta automática", async () => {
    const { raiz, lugares } = await instalacao("sem-espaco");
    const servico = { ...servicoDeMentira(lugares), ligar() { throw Error("Falha na partida"); } };
    await assert.rejects(atualizar({
      lugares, servico, pacote: pacote(path.join(raiz,"p2"),"2.0.0"),
      avisar(frase) { if (frase.includes("Voltando")) throw Error("ENOSPC"); },
    }), /Falha na partida/);
    assert.equal(versaoAtual(lugares.pastaApp)?.versao, "1.0.0");
  });

  it("confere a versão anterior antes de desligar o serviço", async () => {
    const { raiz, lugares, trocar } = await instalacao("anterior-incompleta");
    await trocar(pacote(path.join(raiz,"p2"), "2.0.0"));
    const plano = planejarVolta(lugares);
    fs.rmSync(path.join(plano.para.pasta, "servidor/index.js"));
    let parou = false;
    const servico = { ...servicoDeMentira(lugares), desligar: () => { parou = true; }, ligar() { throw Error("Partida indevida"); } };
    await assert.rejects(voltar(lugares, servico, plano), /incomplet|alterad/);
    assert.equal(parou, false);
  });
});

it("voltar recusa uma confirmação antiga depois de outra atualização", { skip }, async () => {
  const { raiz, lugares, trocar } = await instalacao("confirmacao-antiga");
  await trocar(pacote(path.join(raiz,"p2"),"2.0.0"));
  const antigo = planejarVolta(lugares);
  await trocar(pacote(path.join(raiz,"p3"),"3.0.0"));
  const servico = { ...servicoDeMentira(lugares), desligar() { throw Error("Parou antes de conferir"); } };
  await assert.rejects(voltar(lugares, servico, antigo), /mudou|anterior/);
});

it("se o disco recusa a nova anotação, religa sem regravar a antiga nem restaurar dados intactos", { skip }, async () => {
  const { raiz, lugares, trocar } = await instalacao("falha-anotacao");
  await trocar(pacote(path.join(raiz,"p2"),"2.0.0"));
  const plano = planejarVolta(lugares);
  fs.mkdirSync(path.join(lugares.pastaApp, "anterior.json.novo"));
  const servico = servicoDeMentira(lugares);
  servico.ligar();
  try {
    await assert.rejects(atualizar({ lugares, servico, pacote:pacote(path.join(raiz,"p3"),"3.0.0"), avisar() {}, limiteMs:5000 }), /Voltei para a versão 2.0.0/);
    assert.ok(servico.ligado());
    assert.deepEqual(planejarVolta(lugares),plano);
    assert.equal(fs.readdirSync(raiz).some(p => p.includes("antes-de-restaurar")),false);
  } finally {
    servico.desligar();
  }
});
