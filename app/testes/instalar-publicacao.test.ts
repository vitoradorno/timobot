// Versão publicada, botão "Atualizar agora", imagem do computador adiantada e o `conferir`, sem rede de fora.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { apontar } from "../servidor/central/atualizacao.ts";
import { Atualizador, modoDe, pastaDaInstalacao } from "../servidor/central/atualizacao-da-tela.ts";
import { conferirInstalacao } from "../servidor/central/conferir.ts";
import { baixarPacote, compararVersoes, consultarUltima, limparNotas, repositorioDe, SemAcesso } from "../servidor/central/publicacao.ts";
import { prepararAntes } from "../servidor/computador/caixa/preparar-antes.ts";
import { githubFalso } from "./apoio/github-falso.ts";
import { pastaTemporaria, portaLivre } from "./apoio/instalar.ts";
import { noWindows } from "./apoio/programa.ts";

const trabalho = pastaTemporaria("publicacao");
const CHAVE = "github_pat_so_de_leitura_0123456789";
let github: Awaited<ReturnType<typeof githubFalso>>;
const pacote = path.join(trabalho, "pacote.bin");

before(async () => {
  fs.writeFileSync(pacote, "conteúdo do pacote");
  github = await githubFalso();
});
after(async () => {
  await github.fechar();
  fs.rmSync(trabalho, { recursive: true, force: true });
});

const consulta = (chave: string | null = null) => ({ repositorio: "alguem/qualquer", chave, api: github.base });

describe("o que há publicado", () => {
  it("compara números de versão", () => {
    assert.equal(compararVersoes("1.10.0", "1.9.3"), 1);
    assert.equal(compararVersoes("1.1.0-rc.1", "1.1.0"), -1);
    assert.equal(compararVersoes("v1.1.0", "1.1.0"), 0);
  });

  it("limpa as notas antes de mostrar", () => {
    const sujo = '<!-- x --><img src=x onerror=alert(1)>## Novo\n* **Skills** em [lista](https://mau.example) ![i](https://mau.example/p.png)\n\n\n\nveja https://mau.example/a';
    assert.equal(limparNotas(sujo), "Novo\n- Skills em lista \n\nveja");
  });

  it("tira o repositório da variável ou do pacote, nunca do código", () => {
    fs.writeFileSync(path.join(trabalho, "package.json"), JSON.stringify({ repositorio: "quem/publicou" }));
    assert.equal(repositorioDe(trabalho, {}), "quem/publicou");
    assert.equal(repositorioDe(trabalho, { TIMOBOT_REPOSITORIO: "outro/lugar" }), "outro/lugar");
    assert.equal(repositorioDe(trabalho, { TIMOBOT_REPOSITORIO: "../../etc" }), null);
    assert.equal(repositorioDe(path.join(trabalho, "nada"), {}), null);
  });

  it("particular sem chave diz que falta a chave; a chave só vai para o GitHub", async () => {
    Object.assign(github.estado, { versao: "1.2.0", notas: "- Coisa nova", pacote, chave: CHAVE, somaErrada: false });
    await assert.rejects(consultarUltima(consulta()), SemAcesso);
    await assert.rejects(consultarUltima(consulta("errada-errada-errada-errada")), /não vale mais/);
    const publicada = await consultarUltima(consulta(CHAVE));
    assert.equal(publicada.versao, "1.2.0");
    const arquivo = await baixarPacote(consulta(CHAVE), publicada, path.join(trabalho, "baixados"));
    assert.equal(fs.readFileSync(arquivo, "utf8"), "conteúdo do pacote");
    const vistos: string[] = [];
    await baixarPacote(
      { ...consulta(CHAVE), buscar: (async (u: string, o: RequestInit) => (vistos.push(JSON.stringify(o.headers)), fetch(github.base + new URL(u).pathname, o))) as typeof fetch },
      { ...publicada, pacote: { nome: "timobot-1.2.0.tgz", endereco: "http://fora.example/arquivos/0", soma: "http://fora.example/arquivos/1" } },
      path.join(trabalho, "fora"),
    ).catch(() => {});
    assert.ok(vistos.length && vistos.every((v) => !v.includes(CHAVE)), "a chave não sai do GitHub");
    github.estado.somaErrada = true;
    await assert.rejects(baixarPacote(consulta(CHAVE), publicada, path.join(trabalho, "errado")), /não confere/);
    assert.equal(fs.existsSync(path.join(trabalho, "errado")), false);
  });
});

describe("o botão da tela", { skip: noWindows && "atalhos de versão pedem Linux ou Mac" }, () => {
  const casa = path.join(trabalho, "casa");
  const pastaApp = path.join(casa, "app");
  const programa = path.join(pastaApp, "1.0.0");
  const dados = path.join(casa, "dados");
  const lancados: string[] = [];
  let relogio = Date.parse("2026-12-29T12:00:00Z");

  const novo = (env: NodeJS.ProcessEnv = {}, pastaPrograma = programa) =>
    new Atualizador({
      pastaDados: dados,
      porta: 1,
      versao: "1.0.0",
      arquivoDaChave: path.join(dados, "cofre.chave"),
      pastaPrograma,
      env: { TIMOBOT_REPOSITORIO: "alguem/qualquer", TIMOBOT_GITHUB_API: github.base, ...env },
      lancar: (_, arquivo) => void lancados.push(arquivo),
      agora: () => relogio,
    });

  before(() => {
    fs.mkdirSync(programa, { recursive: true });
    fs.mkdirSync(dados, { recursive: true });
    fs.writeFileSync(path.join(programa, "package.json"), JSON.stringify({ name: "timobot", version: "1.0.0" }));
    fs.writeFileSync(path.join(dados, "cofre.chave"), "k".repeat(32));
    apontar(pastaApp, "atual", programa);
    Object.assign(github.estado, { versao: "1.2.0", notas: "- Coisa nova", pacote, chave: CHAVE, somaErrada: false });
  });

  it("sabe como esta instalação se atualiza", () => {
    assert.equal(pastaDaInstalacao(programa), pastaApp);
    assert.equal(modoDe(programa, {}), "clique");
    assert.equal(modoDe(programa, { TIMOBOT_CONTEINER: "1" }), "docker");
    assert.equal(modoDe(programa, { TIMOBOT_APLICATIVO: "1" }), "aplicativo");
    assert.equal(modoDe(trabalho, {}), "arquivo");
  });

  it("sem chave avisa; com a chave guarda cifrada e mostra a versão nova", async () => {
    const atualizador = novo();
    assert.equal((await atualizador.estado()).falta, "chave");
    await assert.rejects(atualizador.ajustar({ chave: "curta" }), /não parece uma chave/);
    await atualizador.ajustar({ chave: CHAVE });
    const estado = await atualizador.estado();
    assert.deepEqual(estado.nova, { versao: "1.2.0", notas: "- Coisa nova" });
    assert.equal(estado.falta, null);
    assert.equal(estado.chaveGuardada, true);
    const arquivo = path.join(dados, "atualizacao/ajustes.json");
    assert.equal(fs.readFileSync(arquivo, "utf8").includes(CHAVE), false);
    assert.equal(fs.statSync(arquivo).mode & 0o777, 0o600);
  });

  it("confere no máximo uma vez por dia, e dá para desligar", async () => {
    const antes = github.pedidos.length;
    await novo().estado();
    await novo().estado();
    assert.equal(github.pedidos.length, antes);
    relogio += 25 * 3_600_000;
    await novo().estado();
    assert.equal(github.pedidos.length, antes + 1);
    await novo().ajustar({ procurar: false });
    relogio += 25 * 3_600_000;
    await novo().estado();
    assert.equal(github.pedidos.length, antes + 1);
  });

  it("o aplicativo de computador que se atualiza não pergunta nada; o outro mostra onde baixar", async () => {
    await novo().ajustar({ procurar: true });
    const antes = github.pedidos.length;
    const sozinho = await novo({ TIMOBOT_APLICATIVO: "1", TIMOBOT_APLICATIVO_SE_ATUALIZA: "1" }).estado();
    assert.deepEqual([sozinho.nova, sozinho.seAtualiza], [null, true]);
    assert.equal(github.pedidos.length, antes);
    const app = novo({ TIMOBOT_APLICATIVO: "1" });
    const estado = await app.estado();
    assert.equal(github.pedidos.length, antes + 1);
    assert.deepEqual([estado.nova?.versao, estado.seAtualiza, estado.pagina], ["1.2.0", false, "https://github.com/alguem/qualquer/releases/latest"]);
    await assert.rejects(app.atualizar(), /não se atualiza/);
  });

  it("baixa, confere e passa para o comando, uma vez só", async () => {
    // A hora do andamento é a de verdade.
    relogio = Date.now();
    const atualizador = novo();
    const { fim } = await atualizador.atualizar();
    await assert.rejects(atualizador.atualizar(), /Já há uma atualização/);
    await fim;
    assert.deepEqual(lancados, [path.join(dados, "atualizacao/timobot-1.2.0.tgz")]);
  });

  it("download que não confere não lança nada e conta o motivo", async () => {
    fs.rmSync(path.join(dados, "atualizacao/andamento.json"));
    github.estado.somaErrada = true;
    await (await novo().atualizar()).fim;
    assert.equal(lancados.length, 1);
    const { andamento } = await novo().estado();
    assert.equal(andamento?.situacao, "falhou");
    assert.match(andamento!.texto, /não confere/);
  });
});

/** Um Docker que só anota o que pediram. Não monta nada. */
function dockerFalso(imagens: (codigo: string) => string[], codigo: string) {
  const anotado = path.join(trabalho, `docker-${codigo}.txt`);
  const falso = path.join(trabalho, `docker-${codigo}.mjs`);
  fs.writeFileSync(
    falso,
    `import fs from "node:fs";
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(anotado)}, a.join(" ") + "\\n");
if (a[0] === "image" && a[1] === "ls" && !a.includes("-q")) console.log(${JSON.stringify(imagens(codigo).join("\n"))});
if (a[0] === "version") console.log("28.0.0");
if (a[0] === "build") process.exit(1);`,
  );
  return { comando: `${process.execPath} ${falso}`, pedidos: () => (fs.existsSync(anotado) ? fs.readFileSync(anotado, "utf8") : "") };
}

describe("imagem do computador antes da troca", { skip: noWindows && "o Docker falso é um roteiro do Linux" }, () => {
  async function com(comando: string, codigo: string) {
    const antes = process.env.TIMOBOT_DOCKER;
    process.env.TIMOBOT_DOCKER = comando;
    const frases: string[] = [];
    try {
      await prepararAntes(codigo, (f) => frases.push(f));
      return { frases, falhou: false };
    } catch {
      return { frases, falhou: true };
    } finally {
      if (antes === undefined) delete process.env.TIMOBOT_DOCKER;
      else process.env.TIMOBOT_DOCKER = antes;
    }
  }

  it("computador nunca preparado: não monta nada", async () => {
    const docker = dockerFalso(() => [], "nunca");
    assert.deepEqual(await com(docker.comando, "nunca"), { frases: [], falhou: false });
    assert.doesNotMatch(docker.pedidos(), /^build/m);
  });

  it("já preparado: monta a nova e nunca apaga a que está em uso", async () => {
    const emUso = "timobot-computador:usado-versaoantiga";
    const docker = dockerFalso(() => [emUso], "usado");
    const feito = await com(docker.comando, "usado");
    assert.equal(feito.falhou, true);
    assert.match(feito.frases[0], /Preparando o computador/);
    assert.match(docker.pedidos(), /^build/m);
    assert.equal(docker.pedidos().split("\n").some((l) => l.startsWith("image rm") && l.includes("versaoantiga")), false);
  });
});

describe("conferir", () => {
  it("diz cada parte com o que fazer, sem segredo", async () => {
    const dados = path.join(trabalho, "conferir");
    fs.mkdirSync(dados, { recursive: true });
    const porta = await portaLivre();
    const bin = path.join(trabalho, "bin");
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, "claude"), "", { mode: 0o755 });
    fs.writeFileSync(path.join(bin, "tailscale"), `#!/bin/sh\necho '{"BackendState":"Running","Self":{"DNSName":"casa.rede.ts.net."}}'`, { mode: 0o755 });
    const linhas = await conferirInstalacao({
      versao: "1.1.0",
      pastaDados: dados,
      porta,
      codigo: null,
      endereco: null,
      modo: "arquivo",
      pastaApp: null,
      env: { PATH: `${bin}${path.delimiter}/usr/bin${path.delimiter}/bin`, HOME: trabalho, SEGREDO: CHAVE },
    });
    const de = (id: string) => linhas.find((l) => l.id === id)!;
    assert.equal(de("porta").situacao, "erro");
    assert.match(de("porta").fazer!, /timobot/);
    if (!noWindows) assert.match(de("ias").texto, /Claude Code/);
    assert.equal(de("copia").situacao, "atencao");
    assert.equal(linhas.some((l) => l.id === "servico"), false);
    if (!noWindows) assert.match(de("endereco").fazer!, /tailscale serve --bg \d+.*https:\/\/casa\.rede\.ts\.net/);
    assert.equal(JSON.stringify(linhas).includes(CHAVE), false);
  });

  it("dentro do Docker não cobra Docker nem fala em config.env", async () => {
    const linhas = await conferirInstalacao({
      versao: "1.1.0", pastaDados: trabalho, porta: await portaLivre(), codigo: "abc", endereco: null, modo: "docker", pastaApp: null,
      env: { TIMOBOT_COMPUTADOR: "navegador", PATH: "" },
    });
    assert.equal(linhas.some((l) => l.id === "docker"), false);
    assert.equal(linhas.find((l) => l.id === "computador")?.situacao, "ok");
    assert.match(linhas.find((l) => l.id === "endereco")!.fazer!, /docker compose up -d/);
  });
});

it("se o disco deixar de aceitar o andamento durante o download, o trabalho termina sem rejeição solta", { skip:noWindows }, async () => {
  const pastaApp = path.join(trabalho, "disco");
  const programa = path.join(pastaApp, "1.0.0");
  fs.mkdirSync(programa, {recursive:true});
  fs.writeFileSync(path.join(programa,"package.json"), JSON.stringify({name:"timobot", version:"1.0.0"}));
  apontar(pastaApp,"atual",programa);
  const pastaDados = path.join(pastaApp,"dados");
  const atualizador = new Atualizador({
    pastaDados, porta:1, versao:"1.0.0", arquivoDaChave:"", pastaPrograma:programa,
    env:{TIMOBOT_REPOSITORIO:"teste/local", TIMOBOT_GITHUB_API:github.base},
    buscar:async () => {
      fs.mkdirSync(path.join(pastaDados,"atualizacao/andamento.json.novo"));
      throw Error("Sem conexão");
    },
    lancar:() => assert.fail("não deve lançar o comando"),
  });
  const { fim } = await atualizador.atualizar();
  await assert.doesNotReject(fim);
});

it("interrompe a leitura do arquivo de soma acima do limite, antes de baixar o pacote", async () => {
  let cancelou = false;
  let pedidos = 0;
  const buscar = async () => {
    pedidos++;
    return new Response(new ReadableStream({
      start(c) { c.enqueue(new Uint8Array(8192)); },
      pull(c) { c.close(); },
      cancel() { cancelou = true; },
    }, { highWaterMark:0 }));
  };
  const publicada = {versao:"1.1.0", notas:"", pacote:{nome:"timobot-1.1.0.tgz",endereco:"pacote",soma:"soma"}};
  await assert.rejects(baixarPacote({...consulta(),buscar}, publicada, trabalho));
  assert.equal(pedidos,1);
  assert.ok(cancelou);
});
