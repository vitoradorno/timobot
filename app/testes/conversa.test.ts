import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Convite, Espaco } from "../compartilhado/contas.ts";
import type { EstadoInicial, Mensagem } from "../compartilhado/tipos.ts";
import type { InicioDaTela } from "../servidor/central/central.ts";
import { lerRota, enderecoDe } from "../web/src/estado/rota.ts";
import { dentroDe, lerDentro } from "../web/src/telas/conversa/endereco.ts";
import { contaNoCartao, ehLeitura, fraseDeQuemDigita, ladoDe, montarItens } from "../web/src/telas/conversa/itens.ts";
import { realcar } from "../web/src/telas/conversa/realce.ts";
import { dominioDe, textoLimpo } from "../web/src/telas/conversa/textoLimpo.ts";
import { Navegador, ouvir, type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";

const ANA = { id: "c_ana", nome: "Ana Beatriz de Albuquerque e Silva", cor: "azul", foto: null };
const RUI = { id: "c_rui", nome: "Rui", cor: "verde", foto: null };
let n = 0;
function msg(dados: Partial<Mensagem>): Mensagem {
  n += 1;
  return {
    id: `m${n}`,
    conversaId: "b",
    autor: "bot",
    botId: "b",
    tipo: "texto",
    texto: "oi",
    citacao: null,
    anexos: [],
    pergunta: null,
    aprovacao: null,
    reacao: null,
    itemId: null,
    evento: null,
    navegador: null,
    cartao: null,
    pessoa: null,
    canal: null,
    parcial: false,
    rodadaId: "r1",
    criadaEm: new Date(Date.UTC(2026, 11, 28, 12, 0, n)).toISOString(),
    ...dados,
  } as Mensagem;
}

const terminal = (codigo: number, rodadaId = "r1") =>
  msg({
    tipo: "cartao",
    rodadaId,
    cartao: {
      tipo: "terminal",
      estado: codigo ? "erro" : "concluido",
      comandos: [{ comando: "ls", titulo: "Olhando", saida: "", codigo, duracaoMs: 1000 }],
    },
  });

describe("conversa: o que aparece na tela", () => {
  it("decide o lado de quem falou, e o que veio de canal é de fora", () => {
    assert.equal(ladoDe(msg({ autor: "voce", pessoa: ANA }), "c_ana"), "eu");
    assert.equal(ladoDe(msg({ autor: "voce", pessoa: RUI }), "c_ana"), "colega");
    assert.equal(ladoDe(msg({ autor: "voce", canal: { canalId: "c", tipo: "telegram", contato: "Zé" } }), "c_ana"), "colega");
    assert.equal(ladoDe(msg({ autor: "voce" }), null), "eu");
    assert.equal(ladoDe(msg({}), "c_ana"), "bot");
  });

  it("resposta curta fica em balões; com estrutura vira um bloco de leitura", () => {
    assert.equal(ehLeitura("Feito. Mando já."), false);
    assert.equal(ehLeitura("Um:\n\n- a\n- b"), true);
    assert.equal(ehLeitura("```js\n1\n```"), true);
    assert.equal(ehLeitura("| a | b |\n|---|---|\n| 1 | 2 |"), true);
    assert.equal(ehLeitura("1\n\n2\n\n3\n\n4"), true);
    const itens = montarItens([msg({ texto: "## Título" }), msg({ texto: "resto" })], null, null);
    assert.deepEqual(itens.map((i) => i.tipo), ["data", "leitura"]);
  });

  it("junta os passos seguidos de uma resposta, e só a falha que encerrou grita", () => {
    const contornada = montarItens([terminal(1), terminal(0)], null, null)[1];
    assert.equal(contornada.tipo, "trabalho");
    assert.equal(contornada.tipo === "trabalho" && contornada.falhou, false);
    const fatal = montarItens([terminal(0), terminal(1)], null, null)[1];
    assert.equal(fatal.tipo === "trabalho" && fatal.falhou, true);
    const depois = montarItens([terminal(0), terminal(1), msg({ texto: "vou de outro jeito" }), terminal(0)], null, null)[1];
    assert.equal(depois.tipo === "trabalho" && depois.falhou, false);
    assert.deepEqual(montarItens([terminal(0), terminal(0, "r2")], null, null).map((i) => i.tipo), ["data", "cartao", "cartao"]);
  });

  it("não repete na linha de atividade o que o cartão ao vivo já diz", () => {
    const rodando = msg({ tipo: "cartao", cartao: { tipo: "terminal", estado: "rodando", comandos: [] } });
    assert.equal(contaNoCartao([rodando], "b"), true);
    assert.equal(contaNoCartao([rodando, msg({ autor: "voce", botId: null })], "b"), false);
  });

  it("diz quem está digitando", () => {
    assert.equal(fraseDeQuemDigita([ANA.nome]), "Ana está digitando");
    assert.equal(fraseDeQuemDigita(["Ana", "Rui"]), "Ana e Rui estão digitando");
    assert.equal(fraseDeQuemDigita(["Ana", "Rui", "Lia"]), "Ana e mais 2 estão digitando");
  });

  it("copiar leva texto limpo, com o código intacto e a tabela em colunas", () => {
    const limpo = textoLimpo("## Oi\n**forte** e [aqui](https://exemplo.com.br/x)\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```py\nx = **2\n```");
    assert.match(limpo, /^Oi\nforte e aqui \(https:\/\/exemplo\.com\.br\/x\)/);
    assert.match(limpo, /a\tb\n1\t2/);
    assert.match(limpo, /x = \*\*2/);
    assert.equal(dominioDe("https://www.exemplo.com.br/x?y=1")?.includes("exemplo.com.br"), true);
  });

  it("o realce não perde nem inventa nenhum caractere", () => {
    const codigo = 'const a = "x\\"y"; // fim\n/* aberto';
    assert.equal(realcar(codigo, "ts").map((t) => t.valor).join(""), codigo);
  });

  it("o endereço leva à mensagem, ao item e à página do bot, e volta igual", () => {
    for (const dentro of ["m=m_1", "item=i_1", "pagina=conhecimento&bot=bot_2"]) {
      const endereco = `/e/e_1/c/g_1?${dentro}`;
      const [caminho, busca] = endereco.split("?");
      assert.equal(enderecoDe(lerRota(caminho, `?${busca}`)), endereco);
    }
    const aberto = { conversaId: "bot_1", paginaBot: null, aba: "configuracoes" as const, item: null, mensagem: "m_9" };
    assert.equal(lerDentro(dentroDe(aberto)).mensagem, "m_9");
    assert.equal(dentroDe({ ...aberto, paginaBot: "bot_1" }), "pagina=configuracoes");
    assert.equal(enderecoDe(lerRota("/e/e_1/c/bot_1", "?lixo=1")), "/e/e_1/c/bot_1");
  });
});

describe("conversa: servidor", () => {
  let pasta: string;
  let srv: ServidorDeTeste;
  let joao: Navegador;
  let base: string;
  let botId: string;

  before(async () => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-conversa-"));
    srv = await subirServidor({ pastaDados: pasta });
    const time = (await srv.dona.pedir<Espaco>("/api/espacos", { nome: "Padaria São Jorge", cor: "ambar" })).corpo;
    const convite = (await srv.dona.pedir<Convite>(`/api/espacos/${time.id}/convites`, { papel: "membro" })).corpo;
    joao = new Navegador(srv.raiz);
    const chegou = await joao.pedir<InicioDaTela>(`/api/convites/${convite.endereco!.split("/convite/")[1]}/aceitar`, {
      nome: "João Pedro Vasconcelos",
      email: "jp@distribuidora-sul.com.br",
      senha: "caminhão azul na chuva",
    });
    assert.equal(chegou.status, 200);
    base = `/e/${time.id}`;
    botId = (await srv.dona.pedir<EstadoInicial>(`${base}/api/estado`)).corpo.bots[0].id;
  });
  after(async () => {
    await srv.fechar();
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  type Pagina = { mensagens: Mensagem[]; temMais: boolean; temDepois: boolean; erro?: string };
  const ler = (consulta: string) => srv.dona.pedir<Pagina>(`${base}/api/conversas/${botId}/mensagens${consulta}`);
  const terminou = async (ws: ReturnType<typeof ouvir>, depoisDe: number) => {
    await ws.esperar("rodada", (e) => e.rodada.estado === "concluida" && ws.eventos.indexOf(e) >= depoisDe);
  };

  it("avisa o time que alguém está digitando", async () => {
    const ws = ouvir(joao.aoVivo(`${base}/ws`));
    await ws.esperar("ola");
    assert.equal((await srv.dona.pedir(`${base}/api/conversas/${botId}/digitando`, {})).status, 200);
    const aviso = await ws.esperar("digitando");
    assert.equal(aviso.conversaId, botId);
    assert.match(aviso.pessoa.nome, /^Maria/);
    assert.equal((await srv.dona.pedir(`${base}/api/conversas/bot_nada/digitando`, {})).status, 404);
  });

  it("abre numa mensagem com as vizinhas e desce de onde parou", async () => {
    const espaco = await srv.servidor.espaco(base.slice(3));
    const ids = Array.from({ length: 40 }, (_, i) => espaco.repoMensagens.criar({ conversaId: botId, autor: "voce", texto: `linha ${i}` }).id);
    const meio = await ler(`?em=${ids[10]}&limite=10`);
    assert.equal(meio.status, 200);
    assert.deepEqual(meio.corpo.mensagens.map((m) => m.texto).slice(0, 11), Array.from({ length: 11 }, (_, i) => `linha ${i + 5}`));
    assert.equal(meio.corpo.temMais, true);
    assert.equal(meio.corpo.temDepois, true);
    const resto = await ler(`?depois=${meio.corpo.mensagens.at(-1)!.id}&limite=200`);
    assert.equal(resto.corpo.mensagens.at(-1)!.texto, "linha 39");
    assert.equal(resto.corpo.temDepois, false);
    const sumida = await ler("?em=m_nada");
    assert.equal(sumida.status, 404);
    assert.equal(sumida.corpo.erro, "Essa mensagem não existe mais.");
  });

  it("refaz a última resposta, e recusa quando não há o que refazer", async () => {
    const sem = await srv.dona.pedir<{ erro: string }>(`${base}/api/conversas/bot_nada/refazer`, {});
    assert.equal(sem.status, 409);
    const ws = ouvir(srv.dona.aoVivo(`${base}/ws`));
    await ws.esperar("ola");
    assert.equal((await srv.dona.pedir(`${base}/api/conversas/${botId}/mensagens`, { texto: "Qual o pão de hoje?" })).status, 201);
    await terminou(ws, 0);
    const antes = ws.eventos.length;
    const outra = await srv.dona.pedir(`${base}/api/conversas/${botId}/refazer`, {});
    assert.equal(outra.status, 202);
    await terminou(ws, antes);
    const fim = (await ler("?limite=10")).corpo.mensagens;
    assert.ok(fim.some((m) => m.evento?.texto === "Outra resposta pedida"));
    assert.equal(fim.at(-1)!.autor, "bot");
  });
});
