// Instalar, atualizar, voltar, copiar e desinstalar de verdade, numa casa de mentira: o `instalar.sh`, o comando
// `timobot` e o servidor montado, com um `systemctl` que só mexe na casa de mentira. A máquina não é tocada.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { conferenciaDe, montar } from "../ferramentas/pacote.mjs";
import { APP, ambienteLimpo, criarDona, interfaceDeMentira, pastaTemporaria } from "./apoio/instalar.ts";
import { githubFalso } from "./apoio/github-falso.ts";
import { DONA, Navegador } from "./apoio/servidor.ts";
import { noWindows } from "./apoio/programa.ts";

const soLinuxEMac = { skip: noWindows && "o instalar.sh é do Linux e do Mac; no Windows quem instala é o aplicativo de computador" };

const PORTA = 18496;
const INSTALAR = path.resolve(APP, "../instalar/instalar.sh");

const trabalho = pastaTemporaria("instalar");
const casa = path.join(trabalho, "casa");
const app = path.join(casa, ".timobot-app");
const dados = path.join(casa, ".timobot");
const falsos = path.join(trabalho, "falsos");
const pacotes: Record<string, string> = {};
let env: NodeJS.ProcessEnv;

interface Saida {
  codigo: number;
  texto: string;
}

function rodar(programa: string, args: string[], extra: Record<string, string> = {}): Promise<Saida> {
  return new Promise((ok) => {
    execFile(programa, args, { env: { ...env, ...extra }, timeout: 240_000 }, (erro, saida, erros) => {
      ok({ codigo: erro ? (typeof erro.code === "number" ? erro.code : 1) : 0, texto: `${saida}${erros}` });
    });
  });
}
const timobot = (...args: string[]) => rodar(path.join(casa, ".local/bin/timobot"), args);
const instalar = (pacote: string, extra: string[] = [], ambiente: Record<string, string> = {}) =>
  rodar("sh", ["-c", 'umask 077; exec sh "$@"', "sh", INSTALAR, "--pacote", pacote, ...extra], ambiente);

async function saude(porta = PORTA): Promise<string | null> {
  try {
    return ((await (await fetch(`http://127.0.0.1:${porta}/api/saude`)).json()) as { versao: string }).versao;
  } catch {
    return null;
  }
}

/** Uma versão nova a partir da montada, com o defeito que o teste quiser no começo do servidor. */
function criarPacote(versao: string, antesDeLigar = ""): string {
  const nome = `timobot-${versao}`;
  const pasta = path.join(trabalho, "versoes", nome);
  fs.cpSync(path.join(trabalho, "montada"), pasta, { recursive: true });
  const manifesto = JSON.parse(fs.readFileSync(path.join(pasta, "package.json"), "utf8")) as { version: string };
  manifesto.version = versao;
  fs.writeFileSync(path.join(pasta, "package.json"), JSON.stringify(manifesto));
  if (antesDeLigar) {
    // Os `import` sobem para antes de tudo, então o defeito pode vir no começo do arquivo.
    const indice = path.join(pasta, "servidor/index.js");
    fs.writeFileSync(indice, `${antesDeLigar}\n${fs.readFileSync(indice, "utf8")}`);
  }
  fs.writeFileSync(path.join(pasta, "conferencia.sha256"), conferenciaDe(pasta));
  return pasta;
}

async function empacotarPasta(pasta: string): Promise<string> {
  const tgz = path.join(trabalho, `${path.basename(pasta)}.tgz`);
  assert.equal((await rodar("tar", ["-czf", tgz, "-C", path.dirname(pasta), path.basename(pasta)])).codigo, 0);
  const soma = (await rodar("sha256sum", [tgz])).texto.split(" ")[0];
  fs.writeFileSync(`${tgz}.sha256`, `${soma}  ${path.basename(tgz)}\n`);
  return tgz;
}

before(async () => {
  fs.mkdirSync(casa, { recursive: true });
  fs.mkdirSync(falsos, { recursive: true });
  const falso = (nome: string, corpo: string) => fs.writeFileSync(path.join(falsos, nome), `#!/bin/sh\n${corpo}\n`, { mode: 0o755 });
  falso("systemctl", `exec "${process.execPath}" "${path.join(APP, "testes/apoio/systemctl-falso.mjs")}" "$@"`);
  falso("loginctl", "echo Linger=no");
  falso("gh", "exit 1");
  // Sem isto, o botão de atualizar chegaria ao systemd de verdade desta máquina.
  const solto = `const [...a] = process.argv.slice(1); const env = { ...process.env };
while (a[0]?.startsWith("--")) { const m = /^--setenv=([^=]+)=(.*)$/.exec(a.shift()); if (m) env[m[1]] = m[2]; }
require("node:child_process").spawn(a[0], a.slice(1), { detached: true, stdio: "ignore", env }).unref();`;
  falso("systemd-run", `exec "${process.execPath}" -e '${solto}' -- "$@"`);
  falso("xdg-open", `echo "$@" >> "${casa}/.abriu"`);
  // Nem o teste nem o servidor que ele liga podem chegar ao Docker de verdade.
  for (const nome of ["docker", "sg", "sudo"]) falso(nome, "exit 1");
  env = ambienteLimpo(casa, {
    PATH: [falsos, path.dirname(process.execPath), "/usr/bin", "/bin"].join(":"),
    TIMOBOT_NOME_DO_SERVICO: "timobot-ensaio",
    TIMOBOT_ESPERA_MS: "45000",
  });
  delete env.DISPLAY;
  delete env.WAYLAND_DISPLAY;
  // Sem computador nem motores de verdade nos servidores que o teste liga.
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, "config.env"), 'TIMOBOT_COMPUTADOR="desligado"\nTIMOBOT_SIMULADO="1"\n');

  const montada = path.join(trabalho, "montada");
  montar(montada, { interfacePronta: interfaceDeMentira(trabalho) });
  const atual = (JSON.parse(fs.readFileSync(path.join(montada, "package.json"), "utf8")) as { version: string }).version;
  pacotes.atual = await empacotarPasta(criarPacote(atual));
  pacotes.nova = await empacotarPasta(criarPacote("9.0.0"));
  pacotes.naoLiga = await empacotarPasta(criarPacote("9.1.0", 'process.stderr.write("Erro: peça quebrada de propósito\\n"); process.exit(1);'));
  // Passa no ensaio, escreve nos dados e cai na hora de valer.
  pacotes.caiDepois = await empacotarPasta(
    criarPacote(
      "9.2.0",
      `import { writeFileSync as escreve } from "node:fs";
if (process.env.TIMOBOT_ENSAIO !== "1") {
  escreve(process.env.TIMOBOT_DADOS || process.env.HOME + "/.timobot/" + "bots/estrago.txt", "x");
  process.exit(1);
}`,
    ),
  );
});

after(async () => {
  await rodar(path.join(falsos, "systemctl"), ["--user", "stop", "timobot-ensaio"]);
  fs.rmSync(trabalho, { recursive: true, force: true });
});

describe("instalar numa casa nova", soLinuxEMac, () => {
  it("para sem estragar nada: porta ocupada, disco cheio, soma errada e pacote cortado", async () => {
    const ocupante = net.createServer().listen(PORTA, "127.0.0.1");
    await new Promise((ok) => ocupante.once("listening", ok));
    const ocupada = await instalar(pacotes.atual, ["--porta", String(PORTA)]);
    ocupante.close();
    assert.equal(ocupada.codigo, 1, ocupada.texto);
    assert.match(ocupada.texto, /porta 18496 já está em uso.*--porta 18497/);

    const cheio = await instalar(pacotes.atual, ["--porta", String(PORTA)], { TIMOBOT_ESPACO_MINIMO_KB: "999999999999" });
    assert.match(cheio.texto, /Falta espaço no disco/);

    const errada = await instalar(pacotes.atual, ["--porta", String(PORTA), "--sha256", "0".repeat(64)]);
    assert.match(errada.texto, /SHA-256 do pacote não confere/);

    const cortado = path.join(trabalho, "cortado.tgz");
    const bytes = fs.readFileSync(pacotes.atual);
    fs.writeFileSync(cortado, bytes.subarray(0, bytes.length / 2));
    const meio = await instalar(cortado, ["--porta", String(PORTA)]);
    assert.equal(meio.codigo, 1);
    assert.match(meio.texto, /cortado|estragado|não é um pacote|incompleto/);

    assert.equal(fs.existsSync(path.join(app, "atual")), false);
    assert.equal(fs.existsSync(path.join(casa, ".local/bin/timobot")), false);
    assert.deepEqual(fs.readdirSync(app), ["config.env"], "nada de sobra");
  });

  it("instala, liga e deixa o comando", async () => {
    const feito = await instalar(pacotes.atual, ["--porta", String(PORTA)]);
    assert.equal(feito.codigo, 0, feito.texto);
    assert.match(feito.texto, /instalado[\s\S]*Abra http:\/\/localhost:18496/);
    assert.match(feito.texto, /Sem Docker|não pode usar/);
    assert.match(feito.texto, /sudo loginctl enable-linger/);
    assert.ok(await saude());
    assert.equal(fs.lstatSync(path.join(app, "atual")).isSymbolicLink(), true);
    const programa = fs.realpathSync(path.join(app, "atual"));
    for (const nome of ["", ...fs.readdirSync(programa, { recursive: true, encoding: "utf8" })]) {
      const info = fs.statSync(path.join(programa, nome));
      assert.equal(info.mode & 0o777, info.isDirectory() ? 0o755 : 0o644, nome);
    }
    assert.equal(fs.statSync(path.join(app, "config.env")).mode & 0o777, 0o600);
    assert.equal(fs.statSync(dados).mode & 0o777, 0o700);
    assert.equal(fs.statSync(path.join(app, "registro.log")).mode & 0o777, 0o600);
    const unidade = fs.readFileSync(path.join(casa, ".config/systemd/user/timobot-ensaio.service"), "utf8");
    assert.match(unidade, /^NoNewPrivileges=yes$/m);
    assert.match(unidade, /^ProtectSystem=strict$/m);
    assert.match(unidade, new RegExp(`^ReadWritePaths=${dados} ${app} `, "m"));
    assert.match(unidade, /^WorkingDirectory=.*\.timobot-app\/atual$/m);
    assert.doesNotMatch(unidade, /sudo|User=root/);
  });

  it("rodar de novo não estraga nada", async () => {
    const antes = fs.readdirSync(app).filter((n) => !n.startsWith("registro")).sort();
    const feito = await instalar(pacotes.atual);
    assert.equal(feito.codigo, 0, feito.texto);
    assert.match(feito.texto, /já estava instalada/);
    assert.ok(await saude());
    assert.deepEqual(fs.readdirSync(app).filter((n) => !n.startsWith("registro")).sort(), antes);
  });

  it("sem pacote ao lado, baixa a versão publicada, com chave no particular", async (t) => {
    const github = await githubFalso();
    let aberto = true;
    const fechar = async () => void (aberto && ((aberto = false), await github.fechar()));
    t.after(fechar);
    const versao = path.basename(pacotes.atual).replace(/^timobot-|\.tgz$/g, "");
    Object.assign(github.estado, { versao, pacote: pacotes.atual, chave: "github_pat_leitura_000000000000" });
    const publicada = { TIMOBOT_REPOSITORIO: "alguem/qualquer", TIMOBOT_GITHUB_API: github.base, TIMOBOT_SEM_PERGUNTAS: "1" };
    const baixar = (mais: Record<string, string> = {}) => rodar("sh", [INSTALAR], { ...publicada, ...mais });
    const sem = await baixar();
    assert.equal(sem.codigo, 1, sem.texto);
    assert.match(sem.texto, /falta a chave[\s\S]*gh auth login/);
    const com = await baixar({ TIMOBOT_CHAVE: github.estado.chave! });
    assert.equal(com.codigo, 0, com.texto);
    assert.match(com.texto, /Pacote conferido[\s\S]*já estava instalada/);
    assert.equal(com.texto.includes(github.estado.chave!), false);
    for (const nome of ["config.env", "registro.log"]) assert.equal(fs.readFileSync(path.join(app, nome), "utf8").includes(github.estado.chave!), false, nome);
    github.estado.somaErrada = true;
    assert.match((await baixar({ TIMOBOT_CHAVE: github.estado.chave! })).texto, /não confere/);
    await fechar();
    const fora = await baixar();
    assert.match(fora.texto, /Não consegui baixar o Timobot[\s\S]*--pacote/);
    assert.ok(await saude());
  });

  it("estado, abrir e contas respondem em português", async () => {
    await criarDona(`http://127.0.0.1:${PORTA}`);
    const estado = await timobot("estado");
    assert.equal(estado.codigo, 0, estado.texto);
    assert.match(estado.texto, /✓ Ligado, e liga junto[\s\S]*só nesta máquina[\s\S]*1 conta/);
    assert.match((await timobot("abrir")).texto, /http:\/\/localhost:18496/);
    assert.match((await timobot("contas")).texto, new RegExp(DONA.email.replace("+", "\\+")));
    assert.match((await timobot("link-de-senha", DONA.email)).texto, /http:\/\/localhost:18496\/redefinir\//);
    assert.match((await timobot("ajuda")).texto, /copia restaurar/);
    assert.equal((await timobot("abracadabra")).codigo, 1);
  });
});

describe("atualizar e voltar", soLinuxEMac, () => {
  const marcar = (texto: string) => fs.writeFileSync(path.join(dados, "bots/marca.txt"), texto);
  const marca = () => fs.readFileSync(path.join(dados, "bots/marca.txt"), "utf8");
  const atualDe = () => path.basename(fs.realpathSync(path.join(app, "atual")));

  it("versão que não liga no ensaio não troca nada", async () => {
    marcar("antes");
    const antes = atualDe();
    const feito = await timobot("atualizar", pacotes.naoLiga);
    assert.equal(feito.codigo, 1, feito.texto);
    assert.match(feito.texto, /não ligou no ensaio[\s\S]*Nada mudou/);
    assert.equal(atualDe(), antes);
    assert.equal(fs.existsSync(path.join(app, "9.1.0")), false);
    assert.ok(await saude());
    assert.deepEqual(fs.readdirSync(app).filter((n) => n.startsWith(".")), [], "o ensaio não deixa cópia dos dados para trás");
  });

  it("atualiza, mantém os dados e guarda a anterior", async () => {
    const feito = await timobot("atualizar", pacotes.nova);
    assert.equal(feito.codigo, 0, feito.texto);
    assert.match(feito.texto, /Atualizado: .* → 9\.0\.0/);
    assert.equal(await saude(), "9.0.0");
    assert.equal(marca(), "antes");
    const dona = new Navegador(`http://127.0.0.1:${PORTA}`);
    assert.equal((await dona.pedir("/api/entrar", { email: DONA.email, senha: DONA.senha })).status, 200);
    assert.match((await timobot("copia", "listar")).texto, /antes de atualizar/);
  });

  it("versão que cai depois da troca volta sozinha, com os dados de antes", async () => {
    marcar("o que vale");
    const feito = await timobot("atualizar", pacotes.caiDepois);
    assert.equal(feito.codigo, 1, feito.texto);
    assert.match(feito.texto, /Voltei para a versão 9\.0\.0/);
    assert.equal(await saude(), "9.0.0");
    assert.equal(atualDe(), "9.0.0");
    assert.equal(marca(), "o que vale");
    assert.equal(fs.existsSync(path.join(dados, "bots/estrago.txt")), false);
    assert.equal(fs.existsSync(path.join(app, "9.2.0")), false, "a versão que falhou não fica");
  });

  it("voltar leva à versão anterior", async () => {
    const primeira = path.basename(fs.realpathSync(path.join(app, "anterior")));
    const sem = await timobot("voltar");
    assert.match(sem.texto, /--sim/);
    const feito = await timobot("voltar", "--sim");
    assert.equal(feito.codigo, 0, feito.texto);
    assert.equal(atualDe(), primeira);
    assert.equal(await saude(), primeira);
    assert.equal(marca(), "o que vale");
    const versoes = fs.readdirSync(app, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    assert.equal(versoes.length, 2, versoes.join(", "));
  });
});

describe("atualizar pela tela", soLinuxEMac, () => {
  it("o botão baixa, troca pelo mesmo caminho do comando e conta como foi", async (t) => {
    const github = await githubFalso();
    t.after(github.fechar);
    Object.assign(github.estado, { versao: "9.0.0", notas: "- Coisa nova", pacote: pacotes.nova });
    const config = fs.readFileSync(path.join(app, "config.env"), "utf8");
    fs.writeFileSync(path.join(app, "config.env"), `${config}TIMOBOT_REPOSITORIO="alguem/qualquer"\nTIMOBOT_GITHUB_API="${github.base}"\n`);
    // O serviço põe a pasta do Node na frente: aqui os programas de mentira têm de ganhar dos de verdade.
    const unidade = path.join(casa, ".config/systemd/user/timobot-ensaio.service");
    fs.writeFileSync(unidade, fs.readFileSync(unidade, "utf8").replace('Environment="PATH=', `Environment="PATH=${falsos}:`));
    assert.equal((await timobot("reiniciar")).codigo, 0);
    const dona = new Navegador(`http://127.0.0.1:${PORTA}`);
    assert.equal((await dona.pedir("/api/entrar", { email: DONA.email, senha: DONA.senha })).status, 200);
    const ver = async () => (await dona.pedir("/api/instalacao/versao")).corpo as { atual: string; modo: string; nova: { versao: string } | null; andamento: { situacao: string; texto: string } | null };
    const antes = await ver();
    assert.equal(antes.modo, "clique");
    assert.equal(antes.nova?.versao, "9.0.0");
    assert.equal((await dona.pedir("/api/instalacao/versao/atualizar", {})).status, 202);
    let fim: Awaited<ReturnType<typeof ver>> | null = null;
    for (let i = 0; i < 200 && !fim; i++) {
      await new Promise((ok) => setTimeout(ok, 500));
      const agora = await ver().catch(() => null);
      if (agora?.andamento && agora.andamento.situacao !== "andando") fim = agora;
    }
    assert.equal(fim?.andamento?.situacao, "feita", fim?.andamento?.texto);
    assert.equal(fim?.atual, "9.0.0");
    const linhas = (await dona.pedir("/api/instalacao/conferir")).corpo as unknown as Array<{ id: string; situacao: string }>;
    assert.equal(linhas.find((l) => l.id === "porta")?.situacao, "ok");
    assert.match((await timobot("conferir")).texto, /Versão: 9\.0\.0[\s\S]*Responde na porta/);
  });
});

describe("cópia, diagnóstico e desinstalação", soLinuxEMac, () => {
  it("copia e restaura pelo comando, religando o app", async () => {
    fs.writeFileSync(path.join(dados, "bots/marca.txt"), "na cópia");
    const criada = await timobot("copia", "criar");
    assert.match(criada.texto, /Cópia pronta[\s\S]*chave do cofre/);
    fs.writeFileSync(path.join(dados, "bots/marca.txt"), "depois da cópia");
    const feito = await timobot("copia", "restaurar", "1", "--sim");
    assert.equal(feito.codigo, 0, feito.texto);
    assert.equal(fs.readFileSync(path.join(dados, "bots/marca.txt"), "utf8"), "na cópia");
    assert.ok(await saude());
    assert.match(feito.texto, /antes-de-restaurar/);
  });

  it("o diagnóstico não leva segredo nem conversa", async () => {
    const segredos = ["sk-ant-api03-SEGREDOsegredo123456", "maria.secreta@empresa.com.br", "a receita secreta do bolo de fubá", "K7M2P-9QXT4"];
    fs.appendFileSync(
      path.join(app, "registro.log"),
      [
        `resposta do bot: ${segredos[2]}`,
        `Erro na central: Error: a chave ${segredos[0]} de ${segredos[1]} falhou em "${segredos[2]}"`,
        `Falta criar a primeira conta. http://x/#codigo=${segredos[3]}`,
        "    at atender (file:///app/servidor/central/roteador.js:10:5)",
        `Authorization: Bearer ${segredos[0]}`,
      ].join("\n") + "\n",
    );
    const feito = await timobot("diagnostico");
    assert.equal(feito.codigo, 0, feito.texto);
    for (const segredo of segredos) assert.equal(feito.texto.includes(segredo), false, segredo);
    assert.match(feito.texto, /Timobot [\d.]+[\s\S]*Node: v[\s\S]*Portas: 18496 em uso[\s\S]*roteador\.js/);
    assert.equal(feito.texto.includes(DONA.email), false);
    assert.equal(feito.texto.includes(casa), false, "nem o caminho da pasta pessoal");
  });

  it("desinstalar tira o programa e deixa os dados", async () => {
    assert.match((await timobot("desinstalar")).texto, /--sim/);
    const feito = await timobot("desinstalar", "--sim");
    assert.equal(feito.codigo, 0, feito.texto);
    assert.equal(fs.existsSync(app), false);
    assert.equal(fs.existsSync(path.join(casa, ".local/bin/timobot")), false);
    assert.equal(fs.existsSync(path.join(casa, ".config/systemd/user/timobot-ensaio.service")), false);
    assert.equal(await saude(), null);
    assert.ok(fs.existsSync(path.join(dados, "central.db")));
  });
});
