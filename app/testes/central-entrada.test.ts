import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";
import type { SessaoAberta } from "../compartilhado/contas.ts";
import type { EstadoInicial, Mensagem } from "../compartilhado/tipos.ts";
import { descreverAparelho, resumirEndereco } from "../servidor/central/aparelho.ts";
import type { InicioDaTela } from "../servidor/central/central.ts";
import { criarLinkDeSenha, listarContas } from "../servidor/central/comandos.ts";
import { ErroDaCentral } from "../servidor/central/comum.ts";
import { Limites, redeDe } from "../servidor/central/limites.ts";
import { conferirSenha, conferirSenhaNova, guardarSenha } from "../servidor/central/senhas.ts";
import { MIGRACOES } from "../servidor/dados/migracoes.ts";
import { iniciarServidor } from "../servidor/index.ts";
import { DONA, Navegador, ouvir, SEM_ENFEITE, type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";
import { conferirPermissao } from "./apoio/programa.ts";

const pastaNova = (nome: string) => fs.mkdtempSync(path.join(os.tmpdir(), `timobot-${nome}-`));
const apagar = (pasta: string) => fs.rmSync(pasta, { recursive: true, force: true });

/** Um `timobot.db` como a 0.2 deixava: só as duas primeiras migrações, com conversa dentro. */
function criarBancoDa02(pasta: string, nome: string): void {
  const db = new DatabaseSync(path.join(pasta, "timobot.db"));
  db.exec("CREATE TABLE migracoes (versao INTEGER PRIMARY KEY, aplicada_em TEXT NOT NULL)");
  for (const m of MIGRACOES.filter((x) => x.versao <= 2)) {
    db.exec(m.sql);
    db.prepare("INSERT INTO migracoes VALUES (?, ?)").run(m.versao, "2026-12-24T10:00:00.000Z");
  }
  db.prepare("INSERT INTO preferencias (id, dados) VALUES (1, ?)").run(JSON.stringify({ nome, tema: "escuro", boasVindasFeitas: true }));
  db.prepare(
    "INSERT INTO bots (id, nome, forma, cor, principal, voz, nao_lidas, rascunho, sessao_claude, criado_em) VALUES ('b_antigo', 'Timo', 'bolinha', 'preto', 1, '{}', 3, 'comprar fermento', 'sessao-velha', ?)",
  ).run("2026-12-20T10:00:00.000Z");
  db.prepare(
    "INSERT INTO mensagens (id, conversa_id, autor, bot_id, tipo, texto, criada_em) VALUES ('m_antiga', 'b_antigo', 'bot', 'b_antigo', 'texto', 'Lembra do pão de queijo?', ?)",
  ).run("2026-12-21T10:00:00.000Z");
  db.close();
}

describe("primeira conta", () => {
  it("a pasta da 0.2 vira o espaço pessoal, com conversas, rascunho e aparência", async () => {
    const pasta = pastaNova("antiga");
    criarBancoDa02(pasta, "Seu Osvaldo da Padaria");
    const srv = await iniciarServidor({ ...SEM_ENFEITE, pastaDados: pasta });
    try {
      const pessoa = new Navegador(srv.url);
      const vazio = (await pessoa.pedir<InicioDaTela>("/api/inicio")).corpo;
      assert.equal(vazio.configurado, false);
      assert.equal(vazio.precisaCodigo, false);
      assert.equal(vazio.conta, null);
      assert.equal(vazio.nomeSugerido, "Seu Osvaldo da Padaria");

      const { status, corpo } = await pessoa.pedir<InicioDaTela>("/api/configurar", DONA);
      assert.equal(status, 200);
      assert.equal(corpo.conta?.administraInstalacao, true);
      assert.equal(corpo.comeco?.etapa, "pronto", "quem já usava não refaz as boas-vindas");
      assert.equal(corpo.nomeSugerido, undefined);
      const [espaco] = corpo.espacos;
      assert.equal(espaco.tipo, "pessoal");
      assert.equal(espaco.papel, "dono");
      assert.equal(espaco.naoLidas, 3);
      assert.equal(corpo.espacoAtual, espaco.id);

      const { corpo: estado } = await pessoa.pedir<EstadoInicial>(`/e/${espaco.id}/api/estado`);
      assert.deepEqual(estado.bots.map((b) => [b.id, b.naoLidas, b.rascunho]), [["b_antigo", 3, "comprar fermento"]]);
      assert.equal(estado.preferencias.tema, "escuro");
      assert.equal(estado.espaco.id, espaco.id);
      const { corpo: conversa } = await pessoa.pedir<{ mensagens: Mensagem[] }>(`/e/${espaco.id}/api/conversas/b_antigo/mensagens`);
      assert.equal(conversa.mensagens[0].texto, "Lembra do pão de queijo?");

      assert.equal((await srv.espaco(espaco.id)).config.pastaDados, pasta, "as sessões do Claude dependem da pasta");
      assert.equal(fs.existsSync(path.join(pasta, "espacos")), false);
      conferirPermissao(path.join(pasta, "central.db"), 0o600);

      const denovo = await new Navegador(srv.url).pedir("/api/configurar", { ...DONA, email: "outra@exemplo.com.br" });
      assert.equal(denovo.status, 409);
    } finally {
      await srv.fechar();
      apagar(pasta);
    }
  });

  it("duas primeiras contas ao mesmo tempo: só uma vale", async () => {
    const pasta = pastaNova("corrida");
    const srv = await iniciarServidor({ ...SEM_ENFEITE, pastaDados: pasta });
    try {
      const respostas = await Promise.all(
        ["um@exemplo.com.br", "dois@exemplo.com.br"].map((email) => new Navegador(srv.url).pedir("/api/configurar", { ...DONA, email })),
      );
      assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409]);
      assert.equal(srv.central.contas.quantas(), 1);
    } finally {
      await srv.fechar();
      apagar(pasta);
    }
  });

  it("recusa nome vazio, e-mail torto e senha curta ou óbvia", async () => {
    const pasta = pastaNova("invalida");
    const srv = await iniciarServidor({ ...SEM_ENFEITE, pastaDados: pasta });
    try {
      const pessoa = new Navegador(srv.url);
      for (const errado of [{ nome: "  " }, { email: "maria@padaria" }, { senha: "curta" }, { senha: "1234567890" }, { senha: DONA.email }]) {
        assert.equal((await pessoa.pedir("/api/configurar", { ...DONA, ...errado })).status, 400, JSON.stringify(errado));
      }
      assert.equal(srv.central.configurado, false);
    } finally {
      await srv.fechar();
      apagar(pasta);
    }
  });
});

describe("entrar, sessões e senha", () => {
  let pasta: string;
  let srv: ServidorDeTeste;
  const banco = () => srv.servidor.central["db"];
  const entrar = async (dados: Record<string, unknown> = {}) => {
    const pessoa = new Navegador(srv.raiz);
    const resposta = await pessoa.pedir<InicioDaTela & { erro?: string; voltaEm?: string }>("/api/entrar", {
      email: DONA.email, senha: DONA.senha, lembrar: true, ...dados,
    });
    return { pessoa, ...resposta };
  };

  before(async () => {
    pasta = pastaNova("entrar");
    srv = await subirServidor({ pastaDados: pasta });
  });
  after(async () => {
    await srv.fechar();
    apagar(pasta);
  });

  it("sem login não passa de /api/inicio, e a resposta não conta se o e-mail existe", async () => {
    const fora = new Navegador(srv.raiz);
    assert.equal((await fora.pedir("/api/espacos")).status, 401);
    assert.equal((await fora.pedir("/api/instalacao")).status, 401);
    assert.equal((await fora.pedir(`${srv.config.base}/api/estado`)).status, 401);
    const { corpo } = await fora.pedir<InicioDaTela>("/api/inicio");
    assert.deepEqual([corpo.configurado, corpo.conta, corpo.espacos], [true, null, []]);

    const senhaErrada = await entrar({ senha: "não é esta senha" });
    const semConta = await entrar({ email: "ninguem@exemplo.com.br", senha: "não é esta senha" });
    assert.deepEqual([senhaErrada.status, senhaErrada.corpo], [semConta.status, semConta.corpo]);
    assert.equal(senhaErrada.status, 401);
  });

  it("cinco erros fazem esperar, até com a senha certa, e diz a hora de voltar", async () => {
    srv.servidor.central.limites["registros"].clear();
    for (let i = 0; i < 5; i++) assert.equal((await entrar({ senha: "chute número um" })).status, 401);
    const barrado = await entrar();
    assert.equal(barrado.status, 429);
    assert.match(barrado.corpo.erro ?? "", /às \d\d:\d\d/);
    assert.ok(Date.parse(barrado.corpo.voltaEm ?? "") > Date.now());
    assert.equal((await entrar({ email: "outra@exemplo.com.br" })).status, 401, "outra conta não paga por esta");
    assert.equal((await srv.dona.pedir("/api/espacos")).status, 200, "quem já está dentro continua");
    srv.servidor.central.limites["registros"].clear();
    assert.equal((await entrar()).status, 200);
  });

  it("a espera cresce, passa, e o acerto zera", () => {
    let agora = 1_000_000;
    const limites = new Limites(() => agora);
    const errar = (conta: string, endereco = "1.1.1.1") => limites.tentar(conta, endereco);
    const espera = (conta: string, endereco?: string) => {
      try {
        errar(conta, endereco);
      } catch (erro) {
        assert.ok(erro instanceof ErroDaCentral);
        return Math.round((Date.parse(String(erro.extra.voltaEm)) - agora) / 60_000);
      }
      return 0;
    };
    for (let i = 0; i < 5; i++) errar("a");
    assert.equal(espera("a"), 1);
    agora += 61_000;
    errar("a");
    assert.equal(espera("a"), 2);
    agora += 121_000;
    errar("a").acertou();
    for (let i = 0; i < 4; i++) errar("a");
    assert.equal(espera("a"), 0);

    for (let i = 0; i < 20; i++) errar(`conta-${i}`, "2.2.2.2");
    assert.equal(espera("mais-uma", "2.2.2.2"), 1, "vinte erros no mesmo endereço");
    assert.equal(espera("mais-uma", "3.3.3.3"), 0);

    for (let i = 0; i < 25; i++) errar("espalhada", `10.0.0.${i}`);
    assert.equal(espera("espalhada", "3.3.3.4"), 1, "vinte e cinco erros na mesma conta, de lugares diferentes");
    agora += 61 * 60_000;
    assert.equal(espera("espalhada", "3.3.3.4"), 0);
  });

  it("quem insiste de um lugar só não tranca o dono em outro, nem em um dia inteiro", () => {
    let agora = 1_000_000;
    const limites = new Limites(() => agora);
    let recusas = 0;
    for (let minuto = 0; minuto < 24 * 60; minuto++) {
      agora += 60_000;
      try {
        limites.tentar("dona", "198.51.100.7");
      } catch {
        recusas++;
      }
      if (minuto % 30 === 0) limites.tentar("dona", "203.0.113.5").acertou();
    }
    assert.ok(recusas > 1300, `barrou ${recusas} de 1440`);
  });

  it("endereço IPv6 conta pelo começo, que é o da casa", () => {
    const limites = new Limites();
    for (let i = 0; i < 5; i++) limites.tentar("a", `2001:db8:1:2:${i}::9`);
    assert.throws(() => limites.tentar("a", "2001:0db8:0001:0002:ffff:ffff:ffff:ffff"), /muitas tentativas/);
    limites.tentar("a", "2001:db8:1:3::9").acertou();
    const redes = ["::1", "2001:db8::1", "fe80::1%eth0", "::ffff:10.0.0.7", "10.0.0.7:5123", "[2001:db8:1:2::9]:443", "64:ff9b::1.2.3.4"];
    assert.deepEqual(redes.map(redeDe), [
      "0:0:0:0::/64", "2001:db8:0:0::/64", "fe80:0:0:0::/64", "10.0.0.7", "10.0.0.7", "2001:db8:1:2::/64", "64:ff9b:0:0::/64",
    ]);
  });

  it("uma rajada de pedidos não passa na frente da contagem", async () => {
    const respostas = await Promise.all(Array.from({ length: 12 }, () => entrar({ email: "rajada@exemplo.com.br" })));
    assert.equal(respostas.filter((r) => r.status === 401).length, 5);
    assert.equal(respostas.filter((r) => r.status === 429).length, 7);
    srv.servidor.central.limites["registros"].clear();
  });

  it("o cookie tem as travas, e 'manter conectado' desligado morre com o navegador", async () => {
    const pedir = (lembrar: boolean) =>
      fetch(`${srv.raiz}/api/entrar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: DONA.email, senha: DONA.senha, lembrar }),
      });
    const [longo] = (await pedir(true)).headers.getSetCookie();
    assert.match(longo, /HttpOnly; SameSite=Lax; Max-Age=2592000$/);
    const [curto] = (await pedir(false)).headers.getSetCookie();
    assert.match(curto, /HttpOnly; SameSite=Lax$/);
    const linha = banco().prepare("SELECT expira_em FROM sessoes WHERE lembrar = 0").get() as { expira_em: string };
    assert.ok(Date.parse(linha.expira_em) <= Date.now() + 24 * 60 * 60 * 1000);
  });

  it("a sessão se renova com o uso e vence parada; no banco só fica o hash", async () => {
    const { pessoa } = await entrar();
    const codigo = pessoa.cookie!.split("=")[1];
    const guardado = fs.readdirSync(pasta).filter((a) => a.startsWith("central.db")).map((a) => fs.readFileSync(path.join(pasta, a), "latin1")).join("");
    assert.equal(guardado.includes(codigo), false);
    assert.equal(guardado.includes(DONA.senha), false);

    const { corpo: sessoes } = await pessoa.pedir<SessaoAberta[]>("/api/conta/sessoes");
    const { id } = sessoes.find((s) => s.atual)!;
    const antiga = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString();
    const quaseVencida = new Date(Date.now() + 60_000).toISOString();
    banco().prepare("UPDATE sessoes SET vista_em = ?, cookie_em = ?, expira_em = ? WHERE id = ?").run(antiga, antiga, quaseVencida, id);
    const resposta = await pessoa.fetch(`${srv.url}/api/estado`);
    assert.equal(resposta.status, 200);
    assert.match(resposta.headers.getSetCookie()[0], /Max-Age=2592000/, "o cookie também é renovado");
    assert.equal((await pessoa.fetch(`${srv.url}/api/estado`)).headers.getSetCookie().length, 0, "uma vez por dia basta");
    const { expira_em: nova } = banco().prepare("SELECT expira_em FROM sessoes WHERE id = ?").get(id) as { expira_em: string };
    assert.ok(Date.parse(nova) > Date.now() + 29 * 24 * 60 * 60 * 1000);

    banco().prepare("UPDATE sessoes SET expira_em = ? WHERE id = ?").run(antiga, id);
    assert.equal((await pessoa.pedir("/api/conta/sessoes")).status, 401);
  });

  it("sair e encerrar outra sessão derrubam na hora, com o tempo real avisando antes", async () => {
    const [aqui, ali] = [(await entrar()).pessoa, (await entrar()).pessoa];
    const dali = ouvir(ali.aoVivo(srv.aoVivo));
    await dali.esperar("ola");
    const { corpo: sessoes } = await ali.pedir<SessaoAberta[]>("/api/conta/sessoes");
    const daqui = ouvir(aqui.aoVivo(srv.aoVivo));
    await daqui.esperar("ola");

    assert.equal((await aqui.pedir(`/api/conta/sessoes/${sessoes[0].id}`, undefined, "DELETE")).status, 200);
    assert.match((await dali.esperar("saiu")).motivo, /encerrada/);
    assert.equal(await dali.fim, 4401);
    assert.equal((await ali.pedir("/api/conta/sessoes")).status, 401);

    const cookie = aqui.cookie;
    assert.equal((await aqui.pedir("/api/sair", {})).status, 200);
    assert.equal(aqui.cookie, null, "o navegador esquece o cookie");
    await daqui.esperar("saiu");
    aqui.cookie = cookie;
    assert.equal((await aqui.pedir("/api/conta/sessoes")).status, 401, "e o código antigo não serve mais");
  });

  it("trocar a senha pede a atual e derruba as outras sessões, menos a de quem trocou", async () => {
    const [aqui, ali] = [(await entrar()).pessoa, (await entrar()).pessoa];
    const dali = ouvir(ali.aoVivo(srv.aoVivo));
    await dali.esperar("ola");
    const nova = "pão quentinho às seis";
    assert.equal((await aqui.pedir("/api/conta/senha", { atual: "errada mesmo", nova })).status, 403);
    assert.equal((await aqui.pedir("/api/conta/senha", { atual: DONA.senha, nova: "senha12345" })).status, 400);
    assert.equal((await aqui.pedir("/api/conta/senha", { atual: DONA.senha, nova })).status, 200);
    await dali.esperar("saiu");
    assert.equal((await ali.pedir("/api/espacos")).status, 401);
    assert.equal((await aqui.pedir("/api/espacos")).status, 200);
    assert.equal((await entrar()).status, 401);

    // Volta pelo link de quem esqueceu, feito pelo terminal com o servidor ligado.
    const { endereco } = await criarLinkDeSenha(DONA.email, { pastaDados: pasta, porta: srv.porta, endereco: null });
    const codigo = endereco.split("/redefinir/")[1];
    const fora = new Navegador(srv.raiz);
    assert.deepEqual((await fora.pedir(`/api/redefinir/${codigo}`)).corpo, { nome: DONA.nome, email: DONA.email });
    assert.equal((await fora.pedir(`/api/redefinir/${codigo}`, { senha: DONA.senha })).status, 200);
    assert.equal((await fora.pedir("/api/espacos")).status, 200, "já sai logado");
    assert.equal((await aqui.pedir("/api/espacos")).status, 401);
    assert.equal((await new Navegador(srv.raiz).pedir(`/api/redefinir/${codigo}`, { senha: nova })).status, 404, "vale uma vez só");
    srv.dona.cookie = fora.cookie;
    assert.deepEqual((await listarContas({ pastaDados: pasta, endereco: null })).map((c) => [c.email, c.administra]), [[DONA.email, true]]);
  });

  it("muda nome e cor direto, e-mail só com a senha, e guarda foto sem confiar no tipo que veio", async () => {
    const { dona } = srv;
    const janela = ouvir(dona.aoVivo(srv.aoVivo));
    await janela.esperar("ola");
    assert.equal((await dona.pedir("/api/conta", { nome: "Cida", cor: "turquesa" }, "PATCH")).status, 200);
    assert.equal((await janela.esperar("pessoas")).pessoas[0].nome, "Cida");
    assert.equal((await dona.pedir("/api/conta", { cor: "#ff0000" }, "PATCH")).status, 400);
    assert.equal((await dona.pedir("/api/conta", { email: "cida@exemplo.com.br" }, "PATCH")).status, 400);
    assert.equal((await dona.pedir("/api/conta", { email: "cida@exemplo.com.br", senhaAtual: DONA.senha }, "PATCH")).status, 200);
    assert.equal((await dona.pedir("/api/conta", { nome: DONA.nome, email: DONA.email, senhaAtual: DONA.senha }, "PATCH")).status, 200);

    const mandarFoto = (corpo: Uint8Array<ArrayBuffer>) => dona.fetch("/api/conta/foto", { method: "PUT", headers: { "Content-Type": "image/png" }, body: corpo });
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    assert.equal((await mandarFoto(svg)).status, 400);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const { foto } = (await (await mandarFoto(png)).json()) as { foto: string };
    const lida = await dona.fetch(foto);
    assert.equal(lida.headers.get("content-type"), "image/png");
    assert.deepEqual(new Uint8Array(await lida.arrayBuffer()), png);
    assert.equal((await new Navegador(srv.raiz).fetch(foto)).status, 401);
    assert.equal((await dona.pedir("/api/conta/foto", undefined, "DELETE")).corpo.foto, null);
    assert.equal(fs.readdirSync(path.join(pasta, "fotos")).length, 0);
  });

  it("boas-vindas guardam etapa e áreas conhecidas", async () => {
    const { corpo } = await srv.dona.pedir("/api/conta/comeco", { etapa: "bots", areas: ["vendas", "astrologia", "vendas"] }, "PATCH");
    assert.deepEqual(corpo, { etapa: "bots", areas: ["vendas"] });
    assert.equal((await srv.dona.pedir("/api/conta/comeco", { etapa: "festa" }, "PATCH")).status, 400);
  });
});

describe("peças da entrada", () => {
  it("senha guarda os parâmetros junto e confere", async () => {
    const guardada = await guardarSenha("uma frase qualquer");
    assert.match(guardada, /^scrypt\$15\$8\$3\$/);
    assert.equal(await conferirSenha("uma frase qualquer", guardada), true);
    assert.equal(await conferirSenha("uma frase qualque", guardada), false);
    assert.equal(await conferirSenha("uma frase qualquer", null), false);
    for (const facil of ["aaaaaaaaaaaa", "abababababab", "Password123", "0123456789", "abcdefghijkl"]) {
      assert.throws(() => conferirSenhaNova(facil), /fácil de adivinhar/, facil);
    }
    assert.equal(conferirSenhaNova("só letras minúsculas"), "só letras minúsculas");
  });

  it("descreve o aparelho em português e esconde o fim do endereço", () => {
    const casos: Array<[string, string, string]> = [
      ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36", "Chrome no Windows", "computador"],
      ["Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36 Edg/143.0", "Edge no Windows", "computador"],
      ["Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1", "Safari no iPhone", "celular"],
      ["Mozilla/5.0 (Linux; Android 16; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0 Mobile Safari/537.36", "Samsung Internet no Android", "celular"],
      ["curl/8.9.1", "Aparelho desconhecido", "outro"],
    ];
    for (const [cabecalho, aparelho, tipo] of casos) assert.deepEqual(descreverAparelho(cabecalho), { aparelho, tipo });
    assert.equal(resumirEndereco("::ffff:187.12.33.44"), "187.12.x.x");
    assert.equal(resumirEndereco("127.0.0.1"), "esta máquina");
    assert.equal(resumirEndereco("2804:14c:5b::1"), "2804:14c:x");
  });
});

describe("primeira conta atrás de um proxy que o Timobot não conhece", () => {
  it("é recusada quando ninguém declarou o endereço de entrada", async () => {
    const pasta = pastaNova("proxy-calado");
    const srv = await iniciarServidor({ ...SEM_ENFEITE, pastaDados: pasta });
    try {
      for (const [nome, valor] of [["X-Forwarded-For", "203.0.113.7"], ["X-Forwarded-Host", "time.exemplo.com.br"], ["Forwarded", "for=203.0.113.7"]]) {
        const resposta = await fetch(`${srv.url}/api/configurar`, {
          method: "POST",
          headers: { "Content-Type": "application/json", [nome]: valor },
          body: JSON.stringify(DONA),
        });
        assert.equal(resposta.status, 403, nome);
        assert.match(((await resposta.json()) as { erro: string }).erro, /TIMOBOT_ENDERECO/);
      }
      assert.equal(srv.central.configurado, false);
      assert.equal((await new Navegador(srv.url).pedir("/api/configurar", DONA)).status, 200);
    } finally {
      await srv.fechar();
      apagar(pasta);
    }
  });
});
