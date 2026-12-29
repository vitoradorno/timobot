import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { Espaco, Inicio } from "../compartilhado/contas.ts";
import type { ModeloBot, MotorId } from "../compartilhado/tipos.ts";
import { resolverDestino, rotaDoDestino } from "../web/src/estado/destino.ts";
import { comParametrosDaJanela, enderecoDe, lerCodigoDoTerminal, lerRota, voltarSeguro, type Rota } from "../web/src/estado/rota.ts";
import { etapaNaTela, etapasDe, MAXIMO_DE_BOTS, primeiraTarefa, primeiroDaArea, sugerirBots, vizinhas } from "../web/src/telas/comeco/sugestoes.ts";
import { iaMarcada, iasProntas } from "../web/src/telas/comeco/ias.ts";
import { quantoAfundar } from "../web/src/telas/entrada/afundar.ts";
import { contagem, erroDaSenhaNova, erroDoEmail, erroDoNome, primeiroNome, tituloDeEntrada } from "../web/src/telas/entrada/validar.ts";
import { papeisQuePodeDar, podeCuidar, podeMexerEm, tamanhoEmDisco, tempoLigado, venceEm, vistoHa } from "../web/src/telas/equipe/papeis.ts";

const espaco = (id: string, muda: Partial<Espaco> = {}): Espaco => ({
  id, nome: id, tipo: "time", cor: "azul", papel: "membro", pessoas: 2, naoLidas: 0, esperando: 0, criadoEm: "2026-12-01T00:00:00Z", ...muda,
});
const inicio = (muda: Partial<Inicio> = {}): Inicio => ({
  versao: "1.0.0",
  instalacao: "Timobot",
  configurado: true,
  precisaCodigo: false,
  conta: {
    id: "c_1", nome: "Maria Fernanda de Albuquerque Santos", cor: "roxo", foto: null, email: "maria@exemplo.com.br",
    administraInstalacao: true, suspensa: false, criadaEm: "2026-12-01T00:00:00Z", vistaEm: null,
  },
  espacos: [espaco("e_1", { tipo: "pessoal" }), espaco("e_2")],
  espacoAtual: "e_2",
  comeco: { etapa: "pronto", areas: [] },
  ...muda,
});
const ninguem = { conta: null, espacos: [], espacoAtual: null, comeco: null };

describe("endereços", () => {
  it("lê e escreve o mesmo endereço", () => {
    const rotas: Rota[] = [
      { tela: "raiz" },
      { tela: "comecar" },
      { tela: "entrar", voltar: null },
      { tela: "entrar", voltar: "/e/e_1/c/bot_2" },
      { tela: "convite", codigo: "kV3-n_Q8" },
      { tela: "redefinir", codigo: "Qm7" },
      { tela: "espaco", espacoId: "e_1", conversaId: null },
      { tela: "espaco", espacoId: "e_1", conversaId: "bot com espaço/barra" },
    ];
    for (const rota of rotas) {
      const [caminho, busca = ""] = enderecoDe(rota).split("?");
      assert.deepEqual(lerRota(caminho, busca), rota);
    }
  });

  it("endereço desconhecido ou estragado cai na raiz", () => {
    for (const caminho of ["/nada", "/convite", "/e", "/%E0%A4%A", "//"]) assert.equal(lerRota(caminho).tela, "raiz", caminho);
  });

  it("depois de entrar só volta para dentro do app", () => {
    assert.equal(voltarSeguro("/e/e_1/c/b_1"), "/e/e_1/c/b_1");
    for (const ruim of [null, "", "https://golpe.com", "//golpe.com", "/\\golpe.com", "javascript:alert(1)", "/convite/x", "/e/"]) {
      assert.equal(voltarSeguro(ruim), null, String(ruim));
    }
    assert.equal(enderecoDe(lerRota("/entrar", "?voltar=https://golpe.com")), "/entrar");
  });

  it("a janela solo continua solo, e o resto da busca não acompanha", () => {
    assert.equal(comParametrosDaJanela("/e/e_1", "?solo&conversa=b_1"), "/e/e_1?solo");
    assert.equal(comParametrosDaJanela("/entrar?voltar=%2Fe%2F1", "?exemplo=entrar"), "/entrar?voltar=%2Fe%2F1&exemplo=entrar");
  });

  it("código do terminal vem depois do #", () => {
    assert.equal(lerCodigoDoTerminal("#codigo=K7QM-2XRP"), "K7QM-2XRP");
    assert.equal(lerCodigoDoTerminal(""), "");
  });
});

describe("para onde a pessoa vai", () => {
  const na = (caminho: string, dados: Partial<Inicio> = {}) => resolverDestino(inicio(dados), lerRota(...(caminho.split("?") as [string, string?])));

  it("sem primeira conta, tudo leva às boas-vindas, menos um link recebido", () => {
    assert.equal(na("/", { ...ninguem, configurado: false }).tela, "comeco");
    assert.equal(na("/e/e_1", { ...ninguem, configurado: false }).tela, "comeco");
    assert.equal(na("/convite/x", { ...ninguem, configurado: false }).tela, "convite");
  });

  it("sem ninguém dentro, pede para entrar e lembra o lugar", () => {
    assert.deepEqual(na("/e/e_1/c/b_1", ninguem), { tela: "entrar", voltar: "/e/e_1/c/b_1" });
    assert.deepEqual(na("/", ninguem), { tela: "entrar", voltar: null });
  });

  it("quem entra volta para onde estava", () => {
    const destino = na("/entrar?voltar=/e/e_1/c/b_1");
    assert.deepEqual(destino, { tela: "espaco", espacoId: "e_1", conversaId: "b_1", pedidoSemAcesso: false });
  });

  it("quem já está dentro não vê a entrada; vai ao último espaço", () => {
    const destino = na("/entrar");
    assert.equal(destino.tela === "espaco" && destino.espacoId, "e_2");
  });

  it("espaço alheio ou inexistente dá a mesma resposta: o último espaço, com aviso", () => {
    assert.deepEqual(na("/e/e_999/c/b_1"), { tela: "espaco", espacoId: "e_2", conversaId: null, pedidoSemAcesso: true });
  });

  it("boas-vindas pela metade voltam antes de qualquer espaço", () => {
    assert.equal(na("/e/e_1", { comeco: { etapa: "bots", areas: [] } }).tela, "comeco");
  });

  it("conta sem espaço não vira tela branca, e o endereço não fica trocando", () => {
    const destino = na("/", { espacos: [], espacoAtual: null });
    assert.equal(destino.tela, "sem_espaco");
    for (const caminho of ["/", "/entrar", "/e/e_1", "/e/e_9", "/comecar"]) {
      const um = na(caminho);
      const dois = resolverDestino(inicio(), rotaDoDestino(um));
      assert.equal(enderecoDe(rotaDoDestino(dois)), enderecoDe(rotaDoDestino(um)), caminho);
    }
  });
});

describe("boas-vindas", () => {
  const pasta = path.join(import.meta.dirname, "..", "modelos");
  const ids = fs.readdirSync(pasta).filter((a) => a.endsWith(".json")).map((a) => (JSON.parse(fs.readFileSync(path.join(pasta, a), "utf8")) as { id?: string }).id ?? a.replace(/\.json$/, ""));
  const modelos = ids.map((id) => ({ id, nome: id }) as ModeloBot);
  const AREAS = ["marketing", "vendas", "atendimento", "operacoes", "financeiro", "pessoas", "produto", "tecnologia", "estudos", "vida"];

  it("toda área tem bot que existe em modelos/", () => {
    for (const area of AREAS) {
      assert.ok(sugerirBots(modelos, [area], []).length >= 3, area);
      assert.ok(primeiroDaArea(modelos, area, []), area);
    }
    assert.equal(sugerirBots(modelos, [], []).length, 3);
  });

  it("quem marca várias áreas vê bot de todas, sem repetir", () => {
    const vistos = sugerirBots(modelos, ["marketing", "financeiro", "estudos"], []).map((m) => m.id);
    assert.equal(new Set(vistos).size, vistos.length);
    for (const area of ["marketing", "financeiro", "estudos"]) assert.ok(vistos.includes(primeiroDaArea(modelos, area, [])!), area);
  });

  it("bot ligado não some quando a área é desmarcada", () => {
    const ligado = primeiroDaArea(modelos, "vendas", [])!;
    assert.ok(sugerirBots(modelos, ["estudos"], [ligado]).some((m) => m.id === ligado));
    assert.notEqual(primeiroDaArea(modelos, "vendas", [ligado]), ligado);
  });

  it("área que não existe não quebra", () => {
    assert.equal(primeiroDaArea(modelos, "toString", []), null);
    assert.equal(primeiraTarefa(["nada"]), primeiraTarefa([]));
    assert.ok(MAXIMO_DE_BOTS >= 4);
  });

  it("quem administra passa por cinco etapas; convidado, só por duas", () => {
    assert.deepEqual(etapasDe(true), ["conta", "ia", "bots", "computador", "convites"]);
    assert.deepEqual(etapasDe(false), ["conta", "bots"]);
    assert.equal(etapaNaTela("ia", false), "bots");
    assert.deepEqual(vizinhas("ia", true), { antes: null, depois: "bots" });
    assert.deepEqual(vizinhas("convites", true), { antes: "computador", depois: "pronto" });
    assert.deepEqual(vizinhas("bots", false), { antes: null, depois: "pronto" });
  });
});

describe("o que se confere antes de enviar", () => {
  it("nome, e-mail e senha", () => {
    assert.equal(erroDoNome("Zé"), null);
    assert.ok(erroDoNome("   "));
    for (const bom of ["ze@aurora.com", " maria.fernanda+teste@estudio-aurora.com.br "]) assert.equal(erroDoEmail(bom), null, bom);
    for (const ruim of ["", "ze", "ze@", "ze@aurora", "ze aurora@x.com"]) assert.ok(erroDoEmail(ruim), ruim);
    assert.equal(erroDaSenhaNova("dez letras"), null);
    assert.equal(erroDaSenhaNova("nove letr"), "Falta 1 caractere.");
    assert.equal(erroDaSenhaNova("🦊🦊"), "Faltam 8 caracteres.");
  });

  it("textos que dependem do nome e do tempo", () => {
    assert.equal(tituloDeEntrada("Timobot da Acme"), "Entrar no Timobot da Acme");
    assert.equal(tituloDeEntrada("Estúdio Aurora"), "Entrar em Estúdio Aurora");
    assert.equal(primeiroNome("  Maria Fernanda "), "Maria");
    assert.equal(contagem(247), "4:07");
    assert.equal(contagem(-3), "0:00");
  });
});

describe("equipe", () => {
  const agora = Date.parse("2026-12-27T15:00:00Z");
  const antes = (min: number) => new Date(agora - min * 60_000).toISOString();

  it("só dono mexe em dono ou faz outro dono", () => {
    assert.deepEqual(papeisQuePodeDar("dono"), ["membro", "admin", "dono"]);
    assert.deepEqual(papeisQuePodeDar("admin"), ["membro", "admin"]);
    assert.deepEqual(papeisQuePodeDar("membro"), []);
    assert.equal(podeMexerEm("admin", "dono"), false);
    assert.equal(podeMexerEm("admin", "admin"), true);
    assert.equal(podeMexerEm("dono", "dono"), true);
    assert.equal(podeMexerEm("membro", "membro"), false);
    assert.equal(podeCuidar(undefined), false);
  });

  it("tempo em frase de gente", () => {
    assert.equal(vistoHa(null, agora), "ainda não entrou");
    assert.equal(vistoHa(antes(1), agora), "agora");
    assert.equal(vistoHa(antes(125), agora), "há 2 h");
    assert.equal(vistoHa(antes(25 * 60), agora), "ontem");
    assert.equal(venceEm(antes(-300), agora), "vence em 5 horas");
    assert.equal(venceEm(antes(-7 * 1440), agora), "vence em 7 dias");
    assert.equal(venceEm(antes(1), agora), "venceu");
    assert.equal(tempoLigado(antes(9 * 1440), agora), "há 9 dias");
  });

  it("tamanho em disco", () => {
    assert.equal(tamanhoEmDisco(1_840_000_000), "1,8 GB");
    assert.equal(tamanhoEmDisco(31_000_000_000), "31 GB");
    assert.equal(tamanhoEmDisco(0), "0 B");
  });
});

describe("turma embaixo do formulário", () => {
  it("fica no lugar quando sobra espaço", () => {
    assert.equal(quantoAfundar(500, 1440, 900, 380), 0);
    assert.equal(quantoAfundar(530, 390, 844, 350), 0);
  });
  it("se abaixa o bastante para o fim do formulário aparecer", () => {
    const desce = quantoAfundar(676, 1024, 768, 380);
    assert.ok(desce > 30 && desce < 80, String(desce));
  });
  it("sai de cena quando só sobraria a testa", () => {
    assert.ok(quantoAfundar(760, 1024, 768, 380) >= 150);
  });
});

describe("IA que já vem marcada", () => {
  const motor = (id: MotorId, conectado: boolean, fonte: "conta" | "chave" | null = conectado ? "conta" : null) => ({ id, conectado, fonte });

  it("o Antigravity conectado aparece como pronto, mas só a pessoa marca", () => {
    const prontas = iasProntas([motor("antigravity", true)], [], true);
    assert.deepEqual(prontas, ["antigravity"]);
    assert.equal(iaMarcada(null, prontas), null);
    assert.equal(iaMarcada("antigravity", prontas), "antigravity");
    assert.equal(iaMarcada("claude", ["antigravity", "codex"]), "codex");
  });
  it("chave só conta quando o provedor aceitou", () => {
    assert.deepEqual(iasProntas([motor("api", true, "chave")], [{ estado: "recusada" }], true), []);
    assert.deepEqual(iasProntas([], [{ estado: "recusada" }, { estado: "ok" }], true), ["api"]);
  });
  it("a conta da máquina não vale no espaço do time", () => {
    const motores = [motor("claude", true), motor("codex", true, "chave")];
    assert.deepEqual(iasProntas(motores, [], false), ["codex"]);
    assert.deepEqual(iasProntas(motores, [], true), ["claude", "codex"]);
  });
});
