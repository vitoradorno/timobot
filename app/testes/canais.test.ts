import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Hono } from "hono";
import type { Canal, ContatoDoCanal } from "../compartilhado/canais.ts";
import type { EventoServidor, Mensagem } from "../compartilhado/tipos.ts";
import { Barramento } from "../servidor/barramento.ts";
import { GerenteDeCanais } from "../servidor/canais/gerente.ts";
import { PRAZO_INTERACAO_MS } from "../servidor/canais/interacoes.ts";
import { PRAZO_PEDIDO_MS } from "../servidor/canais/pareamento.ts";
import type {
  ConteudoSaida,
  MensagemRecebida,
  MudancaEstadoTransporte,
  PonteDosBots,
  Transporte,
} from "../servidor/canais/tipos.ts";
import { carregarConfig } from "../servidor/config.ts";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { RepoBots } from "../servidor/dados/bots.ts";
import type { AmbienteDoEspaco, PessoaNoEspaco } from "../servidor/rotas/ambiente.ts";
import { registrarCanais } from "../servidor/rotas/canais.ts";

class TransporteFalso implements Transporte {
  aoReceber: ((msg: MensagemRecebida) => Promise<void> | void) | null = null;
  aoMudarEstado: ((m: MudancaEstadoTransporte) => void) | null = null;
  ligado = false;
  saiuDaConta = false;
  enviados: Array<{ contato: string; conteudo: ConteudoSaida }> = [];
  digitandoPara: string[] = [];

  async ligar(): Promise<void> {
    this.ligado = true;
    this.aoMudarEstado?.({ estado: "ligado", endereco: "+55 11 99999-0000", aviso: null });
  }

  async desligar(opcoes?: { sairDaConta?: boolean }): Promise<void> {
    this.ligado = false;
    if (opcoes?.sairDaConta) this.saiuDaConta = true;
  }

  async enviar(contato: string, conteudo: ConteudoSaida): Promise<{ externaId?: string }> {
    this.enviados.push({ contato, conteudo });
    return { externaId: String(this.enviados.length) };
  }

  async digitando(contato: string): Promise<void> {
    this.digitandoPara.push(contato);
  }
}

class PonteFalsa implements PonteDosBots {
  recebidas: Array<{ canal: Canal; contato: ContatoDoCanal; texto: string; anexos: Array<{ nome: string; mime: string; bytes: Buffer }> }> = [];
  respostas: Array<{ mensagemId: string; opcoes?: string[]; permitir?: boolean }> = [];
  parados: string[] = [];
  private readonly ouvintes = new Set<(e: EventoServidor) => void>();
  private seq = 0;

  async receber(m: {
    canal: Canal;
    contato: ContatoDoCanal;
    texto: string;
    anexos: Array<{ nome: string; mime: string; bytes: Buffer }>;
  }): Promise<{ mensagemId: string }> {
    this.recebidas.push(m);
    this.seq++;
    return { mensagemId: `m_ext_${this.seq}` };
  }

  async responder(m: { mensagemId: string; opcoes?: string[]; permitir?: boolean }): Promise<void> {
    this.respostas.push(m);
  }

  parar(botId: string): void {
    this.parados.push(botId);
  }

  ouvir(fn: (e: EventoServidor) => void): () => void {
    this.ouvintes.add(fn);
    return () => this.ouvintes.delete(fn);
  }

  emitir(evento: EventoServidor): void {
    for (const fn of this.ouvintes) fn(evento);
  }
}

function criarMensagemBot(parcial: Partial<Mensagem> & { id: string; conversaId: string }): Mensagem {
  return {
    autor: "bot",
    botId: parcial.conversaId,
    tipo: "texto",
    texto: "",
    citacao: null,
    anexos: [],
    pergunta: null,
    aprovacao: null,
    itemId: null,
    evento: null,
    navegador: null,
    cartao: null,
    pessoa: null,
    canal: null,
    reacao: null,
    rodadaId: null,
    parcial: false,
    criadaEm: new Date().toISOString(),
    ...parcial,
  };
}

function criarRodadaEvento(id: string, botId: string): EventoServidor {
  return {
    tipo: "rodada",
    rodada: {
      id,
      conversaId: botId,
      botId,
      origem: "conversa",
      rotinaId: null,
      estado: "rodando",
      motor: "simulado",
      modelo: null,
      fonte: "conta",
      pessoaId: null,
      passos: [],
      uso: null,
      erro: null,
      iniciadaEm: new Date().toISOString(),
      terminadaEm: null,
    },
  };
}

function criarAmbienteTeste(criarTransporte: () => Transporte) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-canais-test-"));
  const config = carregarConfig({ pastaDados: pasta, simuladoHabilitado: true });
  const db = abrirBanco(config.caminhoBanco);
  const repoBots = new RepoBots(db);
  const bot = repoBots.criar({ nome: "Timo", forma: "bolinha", cor: "preto", principal: true });
  const barramento = new Barramento();
  const ponte = new PonteFalsa();
  let relogio = Date.parse("2026-12-27T12:00:00.000Z");

  const gerente = new GerenteDeCanais({
    db,
    config,
    ponte,
    barramento,
    buscarBot: (id) => {
      const b = repoBots.buscar(id);
      return b ? { id: b.id, nome: b.nome } : null;
    },
    criarTransporte: () => criarTransporte(),
    agora: () => relogio,
    esperaReconexaoMs: () => 20,
  });
  gerente.iniciar();

  const app = new Hono<AmbienteDoEspaco>();
  registrarCanais(app, { gerenteCanais: gerente });

  return {
    bot,
    ponte,
    gerente,
    app,
    avancarMs: (ms: number) => {
      relogio += ms;
    },
    fechar: async () => {
      await gerente.fechar();
      db.close();
      fs.rmSync(pasta, { recursive: true, force: true });
    },
  };
}

function msgEntrada(dados: Partial<MensagemRecebida> & { externo: string; nomeContato: string }): MensagemRecebida {
  return {
    tipoContato: "pessoa",
    texto: "",
    anexos: [],
    mencionouBot: false,
    respondeuBot: false,
    ...dados,
  };
}

function pessoaComPapel(papel: "membro" | "admin" | "dono"): PessoaNoEspaco {
  return {
    papel,
    sessaoId: "ses_1",
    conta: {
      id: `cnt_${papel}`,
      nome: "Teste",
      email: "teste@exemplo.com",
      cor: "azul",
      foto: null,
      administraInstalacao: papel !== "membro",
      suspensa: false,
      criadaEm: "2026-12-27T10:00:00.000Z",
      vistaEm: null,
    },
  };
}

test("rotas de canais exigem papel admin e protegem criação, edição e remoção", async () => {
  const transporte = new TransporteFalso();
  const amb = criarAmbienteTeste(() => transporte);

  try {
    const rMembro = await amb.app.fetch(new Request("http://127.0.0.1/canais"), { pessoa: pessoaComPapel("membro") });
    assert.equal(rMembro.status, 403);

    const rCriar = await amb.app.fetch(
      new Request("http://127.0.0.1/canais", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo: "whatsapp", botId: amb.bot.id, nome: "WhatsApp da Equipe" }),
      }),
      { pessoa: pessoaComPapel("admin") },
    );
    assert.equal(rCriar.status, 201);
    const canal = (await rCriar.json()) as Canal;
    assert.equal(canal.tipo, "whatsapp");
    assert.equal(canal.nome, "WhatsApp da Equipe");

    const rPausa = await amb.app.fetch(
      new Request(`http://127.0.0.1/canais/${canal.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ativo: false }),
      }),
      { pessoa: pessoaComPapel("admin") },
    );
    assert.equal(rPausa.status, 200);
    assert.equal(((await rPausa.json()) as Canal).estado, "desligado");

    const rDel = await amb.app.fetch(new Request(`http://127.0.0.1/canais/${canal.id}`, { method: "DELETE" }), {
      pessoa: pessoaComPapel("admin"),
    });
    assert.equal(rDel.status, 200);
    assert.equal(amb.gerente.listar().length, 0);
  } finally {
    await amb.fechar();
  }
});

test("pareamento: código de 6 letras, limite de 3 pedidos, expiração de 1h, permitir, bloquear e isolamento do app", async () => {
  const transporte = new TransporteFalso();
  const amb = criarAmbienteTeste(() => transporte);

  try {
    const canal = await amb.gerente.criar({ tipo: "whatsapp", botId: amb.bot.id });
    await new Promise((r) => setTimeout(r, 20));

    let marcouLida = false;
    await transporte.aoReceber?.({
      externo: "5511900000001@s.whatsapp.net",
      nomeContato: "<b>Marina</b> <script>x</script>",
      tipoContato: "pessoa",
      texto: "Oi bot!",
      anexos: [],
      mencionouBot: false,
      respondeuBot: false,
      marcarLida: async () => {
        marcouLida = true;
      },
    });

    assert.equal(amb.ponte.recebidas.length, 0);
    assert.equal(marcouLida, false);
    assert.equal(transporte.enviados.length, 1);

    const contatos1 = amb.gerente.listarContatos(canal.id)!;
    assert.equal(contatos1.length, 1);
    assert.equal(contatos1[0].estado, "pedindo");
    assert.match(contatos1[0].codigo ?? "", /^[A-HJ-NP-Z]{6}$/);
    assert.ok(transporte.enviados[0].conteudo.texto?.includes(contatos1[0].codigo!));

    // Mais 2 contatos atingem o limite de 3; o 4º não cria registro.
    for (const num of ["2", "3", "4"]) {
      await transporte.aoReceber?.({
        externo: `551190000000${num}@s.whatsapp.net`,
        nomeContato: `Pessoa ${num}`,
        tipoContato: "pessoa",
        texto: "Oi",
        anexos: [],
        mencionouBot: false,
        respondeuBot: false,
      });
    }
    assert.equal(amb.gerente.listarContatos(canal.id)!.length, 3);

    // Bloqueado nunca recebe resposta.
    const contato2 = amb.gerente.listarContatos(canal.id)!.find((c) => c.nome === "Pessoa 2")!;
    amb.gerente.atualizarContato(contato2.id, "bloqueado");
    const enviosAntesBloq = transporte.enviados.length;
    await transporte.aoReceber?.({
      externo: "5511900000002@s.whatsapp.net",
      nomeContato: "Pessoa 2",
      tipoContato: "pessoa",
      texto: "Me responde!",
      anexos: [],
      mencionouBot: false,
      respondeuBot: false,
    });
    assert.equal(transporte.enviados.length, enviosAntesBloq);
    assert.equal(amb.ponte.recebidas.length, 0);

    // Permitido marca como lida, entra marcado como texto externo e resposta volta só para ele.
    amb.gerente.atualizarContato(contatos1[0].id, "permitido");
    await transporte.aoReceber?.({
      externo: "5511900000001@s.whatsapp.net",
      nomeContato: "<b>Marina</b> <script>x</script>",
      tipoContato: "pessoa",
      texto: "Qual o resumo de hoje?",
      anexos: [],
      mencionouBot: false,
      respondeuBot: false,
      marcarLida: async () => {
        marcouLida = true;
      },
    });
    assert.equal(marcouLida, true);
    assert.equal(amb.ponte.recebidas.length, 1);
    assert.match(amb.ponte.recebidas[0].texto, /^\[Mensagem externa via WhatsApp · /);
    assert.doesNotMatch(amb.ponte.recebidas[0].texto, /<script>/);

    amb.ponte.emitir(criarRodadaEvento("rod_1", amb.bot.id));
    const enviosAntesBot = transporte.enviados.length;
    amb.ponte.emitir({
      tipo: "mensagem",
      mensagem: criarMensagemBot({ id: "m_bot_1", conversaId: amb.bot.id, rodadaId: "rod_1", texto: "Tudo certo, Marina!" }),
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(transporte.enviados.length, enviosAntesBot + 1);
    assert.equal(transporte.enviados.at(-1)?.contato, "5511900000001@s.whatsapp.net");
    assert.equal(transporte.enviados.at(-1)?.conteudo.texto, "Tudo certo, Marina!");

    // Mensagem digitada no app não sai no canal.
    const enviosAntesApp = transporte.enviados.length;
    amb.ponte.emitir({
      tipo: "mensagem",
      mensagem: { ...criarMensagemBot({ id: "m_app_voce", conversaId: amb.bot.id, autor: "voce", botId: null, texto: "Oi no app" }), canal: null },
    });
    amb.ponte.emitir(criarRodadaEvento("rod_app", amb.bot.id));
    amb.ponte.emitir({
      tipo: "mensagem",
      mensagem: criarMensagemBot({ id: "m_bot_app", conversaId: amb.bot.id, rodadaId: "rod_app", texto: "Só no app" }),
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(transporte.enviados.length, enviosAntesApp);

    // Após 1 hora o pedido pendente remanescente some.
    amb.avancarMs(PRAZO_PEDIDO_MS + 1000);
    assert.equal(amb.gerente.listarContatos(canal.id)!.some((c) => c.estado === "pedindo"), false);
  } finally {
    await amb.fechar();
  }
});

test("grupo só responde quando chamado e nunca permite aprovar licença pelo grupo", async () => {
  const transporte = new TransporteFalso();
  const amb = criarAmbienteTeste(() => transporte);

  try {
    const canal = await amb.gerente.criar({ tipo: "whatsapp", botId: amb.bot.id });
    await new Promise((r) => setTimeout(r, 20));

    await transporte.aoReceber?.({
      externo: "1203630001@g.us",
      nomeContato: "Time Produto",
      tipoContato: "grupo",
      remetenteNome: "Carlos",
      texto: "Alguém viu o café?",
      anexos: [],
      mencionouBot: false,
      respondeuBot: false,
    });
    assert.equal(amb.gerente.listarContatos(canal.id)!.length, 0);

    await transporte.aoReceber?.({
      externo: "1203630001@g.us",
      nomeContato: "Time Produto",
      tipoContato: "grupo",
      remetenteNome: "Carlos",
      texto: "Timo, pode resumir?",
      anexos: [],
      mencionouBot: false,
      respondeuBot: false,
    });
    const grupo = amb.gerente.listarContatos(canal.id)![0];
    assert.equal(grupo.tipo, "grupo");
    amb.gerente.atualizarContato(grupo.id, "permitido");

    let lidaSemChamar = false;
    await transporte.aoReceber?.({
      externo: "1203630001@g.us",
      nomeContato: "Time Produto",
      tipoContato: "grupo",
      remetenteNome: "Carlos",
      texto: "Conversa paralela",
      anexos: [],
      mencionouBot: false,
      respondeuBot: false,
      marcarLida: async () => {
        lidaSemChamar = true;
      },
    });
    assert.equal(lidaSemChamar, false);
    assert.equal(amb.ponte.recebidas.length, 0);

    await transporte.aoReceber?.({
      externo: "1203630001@g.us",
      nomeContato: "Time Produto",
      tipoContato: "grupo",
      remetenteNome: "Carlos",
      texto: "Timo, envie o relatório",
      anexos: [],
      mencionouBot: false,
      respondeuBot: false,
    });
    assert.equal(amb.ponte.recebidas.length, 1);

    amb.ponte.emitir(criarRodadaEvento("rod_grupo", amb.bot.id));
    amb.ponte.emitir({
      tipo: "mensagem",
      mensagem: criarMensagemBot({
        id: "m_aprov_grupo",
        conversaId: amb.bot.id,
        rodadaId: "rod_grupo",
        tipo: "aprovacao",
        aprovacao: { ferramenta: "EnviarEmail", titulo: "Enviar e-mail", detalhe: "Relatório", entrada: {}, decisao: "pendente" },
      }),
    });
    await new Promise((r) => setTimeout(r, 10));
    const ultimo = transporte.enviados.at(-1)!;
    assert.equal(ultimo.conteudo.aprovacao, undefined);
    assert.match(ultimo.conteudo.texto ?? "", /aplicativo Timobot/i);
  } finally {
    await amb.fechar();
  }
});

test("botão de licença: aceita uma vez, rejeita clique duplo, outra pessoa, vencido e aceita número no WhatsApp", async () => {
  const transporte = new TransporteFalso();
  const amb = criarAmbienteTeste(() => transporte);

  try {
    const canal = await amb.gerente.criar({ tipo: "whatsapp", botId: amb.bot.id });
    await new Promise((r) => setTimeout(r, 20));

    const cMarina = amb.gerente.repo.registrarPedido({ canalId: canal.id, externo: "101", nome: "Marina", tipo: "pessoa", codigo: "ABCDEF" });
    amb.gerente.atualizarContato(cMarina.id, "permitido");
    amb.gerente.definirPodeAprovar(cMarina.id, true);
    const cJoao = amb.gerente.repo.registrarPedido({ canalId: canal.id, externo: "202", nome: "João", tipo: "pessoa", codigo: "GHJKLM" });
    amb.gerente.atualizarContato(cJoao.id, "permitido");

    const abrirAprovacao = async (rodadaId: string, msgId: string) => {
      await transporte.aoReceber?.({
        externo: "101",
        nomeContato: "Marina",
        tipoContato: "pessoa",
        texto: "Execute a ação",
        anexos: [],
        mencionouBot: false,
        respondeuBot: false,
      });
      amb.ponte.emitir(criarRodadaEvento(rodadaId, amb.bot.id));
      amb.ponte.emitir({
        tipo: "mensagem",
        mensagem: criarMensagemBot({
          id: msgId,
          conversaId: amb.bot.id,
          rodadaId,
          tipo: "aprovacao",
          aprovacao: { ferramenta: "Publicar", titulo: "Publicar página", detalhe: "Subir versão nova", entrada: {}, decisao: "pendente" },
        }),
      });
      await new Promise((r) => setTimeout(r, 10));
      return transporte.enviados.at(-1)!.conteudo.aprovacao!.token;
    };

    const token1 = await abrirAprovacao("rod_ap1", "m_ap1");

    let avisoJoao = "";
    await transporte.aoReceber?.(
      msgEntrada({
        externo: "202",
        nomeContato: "João",
        callback: { id: "cb_1", dados: `ap:${token1}:1`, usuarioExterno: "202", responder: async (a) => { avisoJoao = a ?? ""; } },
      }),
    );
    assert.equal(amb.ponte.respostas.length, 0);
    assert.match(avisoJoao, /quem iniciou/i);

    let aviso1 = "";
    await transporte.aoReceber?.(
      msgEntrada({
        externo: "101",
        nomeContato: "Marina",
        callback: { id: "cb_2", dados: `ap:${token1}:1`, usuarioExterno: "101", responder: async (a) => { aviso1 = a ?? ""; } },
      }),
    );
    assert.equal(amb.ponte.respostas.length, 1);
    assert.deepEqual(amb.ponte.respostas[0], { mensagemId: "m_ap1", permitir: true });
    assert.match(aviso1, /Permitido/i);

    let aviso2 = "";
    await transporte.aoReceber?.(
      msgEntrada({
        externo: "101",
        nomeContato: "Marina",
        callback: { id: "cb_3", dados: `ap:${token1}:0`, usuarioExterno: "101", responder: async (a) => { aviso2 = a ?? ""; } },
      }),
    );
    assert.equal(amb.ponte.respostas.length, 1);
    assert.match(aviso2, /já foi respondido/i);

    const token2 = await abrirAprovacao("rod_ap2", "m_ap2");
    amb.avancarMs(PRAZO_INTERACAO_MS + 1000);
    let avisoVencido = "";
    await transporte.aoReceber?.(
      msgEntrada({
        externo: "101",
        nomeContato: "Marina",
        callback: { id: "cb_4", dados: `ap:${token2}:1`, usuarioExterno: "101", responder: async (a) => { avisoVencido = a ?? ""; } },
      }),
    );
    assert.equal(amb.ponte.respostas.length, 1);
    assert.match(avisoVencido, /venceu/i);

    await abrirAprovacao("rod_ap3", "m_ap3");
    await transporte.aoReceber?.(msgEntrada({ externo: "101", nomeContato: "Marina", texto: "1" }));
    assert.equal(amb.ponte.respostas.length, 2);
    assert.deepEqual(amb.ponte.respostas[1], { mensagemId: "m_ap3", permitir: true });

    // Pergunta respondida por número devolve a continuação da conversa para a mesma pessoa.
    await transporte.aoReceber?.(msgEntrada({ externo: "101", nomeContato: "Marina", texto: "Qual formato prefere?" }));
    amb.ponte.emitir(criarRodadaEvento("rod_pg1", amb.bot.id));
    amb.ponte.emitir({
      tipo: "mensagem",
      mensagem: criarMensagemBot({
        id: "m_pg1",
        conversaId: amb.bot.id,
        rodadaId: "rod_pg1",
        tipo: "pergunta",
        pergunta: {
          titulo: "Formato do relatório",
          multipla: false,
          opcoes: [
            { id: "pdf", rotulo: "PDF" },
            { id: "xlsx", rotulo: "Excel" },
          ],
          respostas: null,
        },
      }),
    });
    await new Promise((r) => setTimeout(r, 10));

    await transporte.aoReceber?.({
      externo: "101",
      nomeContato: "Marina",
      tipoContato: "pessoa",
      texto: "2",
      anexos: [],
      mencionouBot: false,
      respondeuBot: false,
    });
    assert.deepEqual(amb.ponte.respostas.at(-1), { mensagemId: "m_pg1", opcoes: ["xlsx"], confiavel: true });

    // A nova rodada gerada pela resposta da pergunta volta para Marina.
    amb.ponte.emitir(criarRodadaEvento("rod_pg2", amb.bot.id));
    amb.ponte.emitir({
      tipo: "mensagem",
      mensagem: criarMensagemBot({
        id: "m_pg_resp",
        conversaId: amb.bot.id,
        rodadaId: "rod_pg2",
        texto: "Gerando em Excel agora.",
      }),
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(transporte.enviados.at(-1)?.contato, "101");
    assert.equal(transporte.enviados.at(-1)?.conteudo.texto, "Gerando em Excel agora.");
  } finally {
    await amb.fechar();
  }
});
