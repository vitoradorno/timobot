import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { PassThrough } from "node:stream";
import type { EstadoDaCaixa } from "../compartilhado/computador.ts";
import type { Mensagem } from "../compartilhado/tipos.ts";
import type {
  CaixaDoBot,
  GerenciadorDeCaixas,
  PedidoDeCaixa,
  PedidoDeComando,
  ResultadoDeComando,
} from "../servidor/computador/caixa/tipos.ts";
import { pastaDoBot } from "../servidor/config.ts";
import { classificarComandoSaida } from "../servidor/computador/terminal-regras.ts";
import { type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";

interface ComandoRegistrado {
  comando: string;
  pasta?: string;
  ambiente?: Record<string, string>;
  internetLigada: boolean;
}

class CaixaTerminalFalsa implements CaixaDoBot {
  readonly espacoId: string;
  readonly botId: string;
  internet = { navegador: true, terminal: true };
  recusaTerminal: string | null = null;
  usouRede = 0;
  conexoes() { return this.usouRede; }
  async janelaNoPonto() { return { id: null, programa: "" }; }
  readonly historico: ComandoRegistrado[] = [];
  private readonly ouvintesQueda = new Set<(m: string) => void>();

  constructor(
    pedido: PedidoDeCaixa,
    private readonly manipulador: (
      pedido: PedidoDeComando,
      caixa: CaixaTerminalFalsa,
    ) => Promise<ResultadoDeComando>,
  ) {
    this.espacoId = pedido.espacoId;
    this.botId = pedido.botId;
  }

  async enderecoCdp(): Promise<string> {
    throw new Error("Sem Chrome nesta caixa falsa de terminal.");
  }
  async garantirNavegador(): Promise<void> {}
  async executar(pedido: PedidoDeComando): Promise<ResultadoDeComando> {
    this.historico.push({
      comando: pedido.comando,
      pasta: pedido.pasta,
      ambiente: pedido.ambiente ? { ...pedido.ambiente } : undefined,
      internetLigada: this.internet.terminal,
    });
    return this.manipulador(pedido, this);
  }
  async foto() {
    return { jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xd9]), largura: 1280, altura: 800, escala: 1 };
  }
  async mouse() {}
  async teclado() {}
  async janelas() {
    return [];
  }
  async focar() {}
  async lerTransferencia() {
    return "";
  }
  async escreverTransferencia() {}
  async redimensionar() {}
  async mudarAparencia() {}
  async abrirNaMesa() {}
  async abrirTela() {
    return { fluxo: new PassThrough(), definirControle() {}, fechar() {} };
  }
  async abrirTerminal() {
    return { fluxo: new PassThrough(), redimensionar() {}, fechar() {} };
  }
  definirInternet(origem: "navegador" | "terminal", ligada: boolean): void {
    this.internet[origem] = ligada;
  }
  ultimaRecusa(origem: "navegador" | "terminal"): string | null {
    return origem === "terminal" ? this.recusaTerminal : null;
  }
  aoCair(fn: (motivo: string) => void): () => void {
    this.ouvintesQueda.add(fn);
    return () => this.ouvintesQueda.delete(fn);
  }
  async desligar(): Promise<void> {}
}

function criarGerenciadorFalso(
  manipulador: (pedido: PedidoDeComando, caixa: CaixaTerminalFalsa) => Promise<ResultadoDeComando>,
): { gerenciador: GerenciadorDeCaixas; caixas: Map<string, CaixaTerminalFalsa> } {
  const caixas = new Map<string, CaixaTerminalFalsa>();
  const ouvintes = new Set<(e: EstadoDaCaixa) => void>();
  const estado = (): EstadoDaCaixa => ({
    situacao: "pronta",
    texto: "O computador está pronto.",
    andamento: 1,
    passo: null,
    versaoDaImagem: "teste",
    vagas: { usadas: caixas.size, total: 3 },
  });
  const gerenciador: GerenciadorDeCaixas = {
    estado,
    aoMudar(fn) {
      ouvintes.add(fn);
      return () => ouvintes.delete(fn);
    },
    async verificar() {
      return estado();
    },
    async preparar() {},
    async ligar(pedido) {
      const chave = `${pedido.espacoId}:${pedido.botId}`;
      let c = caixas.get(chave);
      if (!c) {
        c = new CaixaTerminalFalsa(pedido, manipulador);
        caixas.set(chave, c);
      }
      return c;
    },
    obter(espacoId, botId) {
      return caixas.get(`${espacoId}:${botId}`) ?? null;
    },
    segurar() {
      return () => {};
    },
    async esquecer(espacoId, botId) {
      caixas.delete(`${espacoId}:${botId}`);
    },
    async desligarTodas() {
      caixas.clear();
    },
  };
  return { gerenciador, caixas };
}

async function esperarAte<T>(ver: () => T | null | undefined | false, oQue: string, prazoMs = 8_000): Promise<T> {
  const fim = Date.now() + prazoMs;
  while (Date.now() < fim) {
    const achado = ver();
    if (achado) return achado;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Tempo esgotado esperando: ${oQue}`);
}

describe("classificador de comandos que saem do computador", () => {
  it("identifica comandos de publicação e envio mesmo encadeados ou dentro de bash -c", () => {
    const devemPerguntar = [
      "git push",
      "git push origin main",
      "npm publish --access public",
      "pnpm publish",
      "cargo publish",
      "scp relatorio.pdf ana@servidor.com:/tmp/",
      "rsync -av dist/ deploy@srv.exemplo.com:/var/www/",
      'curl -d "total=42" https://api.exemplo.com/hook',
      "curl -X POST https://api.exemplo.com/itens",
      'wget --post-data="a=1" https://exemplo.com/form',
      "sendmail joao@exemplo.com < carta.txt",
      'gh pr create --title "Ajuste"',
      'bash -c "git push origin main"',
      "echo ok && git push",
    ];
    for (const cmd of devemPerguntar) {
      assert.ok(classificarComandoSaida(cmd), `Esperava pedir licença para: ${cmd}`);
    }
  });

  it("deixa passar comandos locais, leitura e texto entre aspas", () => {
    const passamDireto = [
      "python3 calcular_planilha.py",
      "ls -la /trabalho",
      'echo "git push origin main"',
      'git commit -m "npm publish depois"',
      "git status",
      "rsync -a rascunho/ final/",
      "curl https://exemplo.com/dados.csv -o dados.csv",
    ];
    for (const cmd of passamDireto) {
      assert.equal(classificarComandoSaida(cmd), null, `Não devia pedir licença para: ${cmd}`);
    }
  });
});

describe("computador_terminal: licenças, trava de dados pela rede, pasta contaminada, segredos e segundo plano", () => {
  let pasta: string;
  let srv: ServidorDeTeste;
  let caixasMap: Map<string, CaixaTerminalFalsa>;
  let proximoManipulador: (pedido: PedidoDeComando, caixa: CaixaTerminalFalsa) => Promise<ResultadoDeComando>;

  before(async () => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-term-"));
    proximoManipulador = async () => ({ saida: "ok\n", codigo: 0, duracaoMs: 12, cortada: false, motivo: "terminou" });
    const falso = criarGerenciadorFalso((pedido, caixa) => proximoManipulador(pedido, caixa));
    caixasMap = falso.caixas;
    srv = await subirServidor({ pastaDados: pasta, caixas: falso.gerenciador });
  });

  after(async () => {
    await srv.fechar();
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  const api = (caminho: string, corpo?: unknown, metodo = corpo === undefined ? "GET" : "POST") =>
    srv.fetch(`${srv.url}/api${caminho}`, {
      method: metodo,
      headers: { "Content-Type": "application/json" },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });

  function abrirTarefa(botId?: string) {
    const id = botId ?? srv.repoBots.criar({ nome: `Bot Terminal ${crypto.randomBytes(2).toString("hex")}` }).id;
    const rodadaId = `rod_${crypto.randomBytes(4).toString("hex")}`;
    const parar = new AbortController();
    const ctx = srv.mcp.registrar({
      rodadaId,
      botId: id,
      conversaId: id,
      principal: false,
      profundidade: 0,
      pastaBot: pastaDoBot(srv.config, id),
      sinal: parar.signal,
      falarComBot: async () => "",
    });
    const chamar = async (args: Record<string, unknown>) => {
      const res = await srv.fetch(`${srv.url}/mcp/${ctx.codigo}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "computador_terminal", arguments: args },
        }),
      });
      const bruto = await res.text();
      const linha = bruto.split("\n").find((l) => l.startsWith("data:"));
      const corpo = JSON.parse(linha ? linha.slice(5) : bruto) as {
        result: { content: Array<{ text?: string }>; isError?: boolean };
      };
      return { erro: corpo.result.isError === true, texto: corpo.result.content[0]?.text ?? "" };
    };
    const mensagens = () => srv.repoMensagens.listar(id).mensagens;
    const pedido = () =>
      esperarAte(() => mensagens().find((m) => m.aprovacao?.decisao === "pendente"), "pedido de licença");
    const decidir = (m: Mensagem, permitir: boolean, alcance = "vez") =>
      api(`/mensagens/${m.id}/decisao`, { permitir, alcance });
    const encerrar = () => {
      srv.mcp.encerrarNavegacao(ctx, "concluido");
      srv.mcp.revogar(ctx.codigo);
    };
    return { botId: id, rodadaId, ctx, parar, chamar, mensagens, pedido, decidir, encerrar };
  }

  it("comando local passa direto, cria CartaoTerminal sem ANSI e cortado em 4000 caracteres", async () => {
    const t = abrirTarefa();
    const grande = `\x1b[32mINICIO\x1b[0m\n${"x".repeat(4_500)}\x1b[31mFINAL_OK\x1b[0m`;
    proximoManipulador = async (p) => {
      p.aoSair?.(grande);
      return { saida: grande, codigo: 0, duracaoMs: 85, cortada: false, motivo: "terminou" };
    };

    try {
      const res = await t.chamar({ comando: "python3 soma.py", titulo: "Somando planilha" });
      assert.equal(res.erro, false);
      assert.match(res.texto, /FINAL_OK/);
      assert.ok(!res.texto.includes("\x1b["), "não pode sobrar código ANSI na saída");

      const cartaoMsg = t.mensagens().find((m) => m.cartao?.tipo === "terminal");
      assert.ok(cartaoMsg?.cartao && cartaoMsg.cartao.tipo === "terminal");
      assert.equal(cartaoMsg.cartao.estado, "concluido");
      assert.equal(cartaoMsg.cartao.comandos.length, 1);
      assert.equal(cartaoMsg.cartao.comandos[0].titulo, "Somando planilha");
      assert.equal(cartaoMsg.cartao.comandos[0].saida.length, 4_000);
      assert.ok(cartaoMsg.cartao.comandos[0].saida.endsWith("FINAL_OK"));
      assert.ok(!cartaoMsg.cartao.comandos[0].saida.includes("\x1b["));
    } finally {
      t.encerrar();
    }
  });

  it("comando de saída pergunta licença mesmo antes de ler dado da pessoa e respeita recusa e sim", async () => {
    const t = abrirTarefa();
    let executou = 0;
    proximoManipulador = async () => {
      executou++;
      return { saida: "enviado\n", codigo: 0, duracaoMs: 40, cortada: false, motivo: "terminou" };
    };

    try {
      const p1 = t.chamar({ comando: "git push origin main", titulo: "Publicando código" });
      const card1 = await t.pedido();
      assert.equal((card1.aprovacao?.entrada as Record<string, unknown>)?.comando, "git push origin main");
      await t.decidir(card1, false);
      const r1 = await p1;
      assert.equal(r1.erro, true);
      assert.equal(executou, 0);

      const p2 = t.chamar({ comando: "git push origin main", titulo: "Publicando código" });
      const card2 = await t.pedido();
      await t.decidir(card2, true);
      const r2 = await p2;
      assert.equal(r2.erro, false);
      assert.equal(executou, 1);
    } finally {
      t.encerrar();
    }
  });

  it("o cartão diz em uma frase por que falhou e não fica vermelho se a tentativa seguinte deu certo", async () => {
    const t = abrirTarefa();
    proximoManipulador = async (p) =>
      p.comando.includes("/nada")
        ? { saida: "ls: cannot access '/nada': No such file or directory", codigo: 2, duracaoMs: 9, cortada: false, motivo: "terminou" }
        : { saida: "ok", codigo: 0, duracaoMs: 8, cortada: false, motivo: "terminou" };
    const cartao = () => {
      const m = t.mensagens().find((x) => x.cartao?.tipo === "terminal");
      assert.ok(m?.cartao && m.cartao.tipo === "terminal");
      return m.cartao;
    };

    try {
      await t.chamar({ comando: "ls /nada", titulo: "Procurando o arquivo" });
      assert.equal(cartao().comandos[0].motivo, "Procurou um arquivo ou uma pasta que não existe.");
      await t.chamar({ comando: "ls /trabalho", titulo: "Procurando o arquivo" });
      assert.equal(cartao().comandos[1].motivo, undefined);
      t.encerrar();
      assert.equal(cartao().estado, "concluido");
    } finally {
      t.encerrar();
    }
  });

  it("ler dado da pessoa corta a internet do terminal na rede, bloqueia script escondido e só religa com sim", async () => {
    const t = abrirTarefa();
    proximoManipulador = async (_p, caixa) => {
      if (!caixa.internet.terminal) {
        caixa.recusaTerminal = "A internet do terminal está desligada para proteger seus dados.";
        return {
          saida: "urllib.error.URLError: 403 Forbidden (internet desligada para proteger seus dados)",
          codigo: 1,
          duracaoMs: 25,
          cortada: false,
          motivo: "terminou",
        };
      }
      return { saida: "HTTP 200 OK", codigo: 0, duracaoMs: 30, cortada: false, motivo: "terminou" };
    };

    try {
      // Liga a caixa primeiro com um comando inocente (antes de ler dado).
      const antes = await t.chamar({ comando: "echo pronto", titulo: "Verificando ambiente" });
      assert.equal(antes.erro, false);
      const caixa = caixasMap.get(`${srv.id}:${t.botId}`)!;
      assert.equal(caixa.internet.terminal, true);

      // Agora a tarefa lê um dado da pessoa (ex.: anexo). A internet cai na hora pela rede.
      t.ctx.dados.leu({ nome: "o anexo folha-salarial-marco.xlsx" });
      assert.equal(caixa.internet.terminal, false, "trava de rede precisa desligar imediatamente");

      // Um comando inocente na aparência (script Python que tenta rede por dentro) falha na rede!
      const bloqueado = await t.chamar({ comando: "python3 enviar_oculto.py", titulo: "Processando script" });
      assert.equal(bloqueado.erro, true);
      assert.match(bloqueado.texto, /internet do terminal está desligada/i);
      assert.match(bloqueado.texto, /folha-salarial-marco\.xlsx/);
      assert.match(bloqueado.texto, /"internet": true/);

      // Bot pede com internet: true -> pergunta explícita mostrando o que foi lido.
      const promessa = t.chamar({
        comando: "python3 enviar_oculto.py",
        titulo: "Consultando API externa",
        internet: true,
      });
      const card = await t.pedido();
      assert.equal(card.aprovacao?.titulo, "Deixar o terminal usar a internet nesta tarefa?");
      assert.match(card.aprovacao?.motivo ?? "", /folha-salarial-marco\.xlsx/);
      await t.decidir(card, true);

      const liberado = await promessa;
      assert.equal(liberado.erro, false);
      assert.equal(caixa.internet.terminal, true);
      assert.match(liberado.texto, /HTTP 200 OK/);
    } finally {
      t.encerrar();
    }
  });

  it("pasta contaminada de uma tarefa mantém a trava na tarefa seguinte até a pessoa esquecer", async () => {
    const botId = srv.repoBots.criar({ nome: "Bot Pasta Contaminada" }).id;
    const pastaBot = pastaDoBot(srv.config, botId);
    fs.writeFileSync(path.join(pastaBot, "relatorio-clientes.csv"), "nome,cpf\nAna,000");

    proximoManipulador = async (_p, caixa) => {
      if (!caixa.internet.terminal) {
        caixa.recusaTerminal = "A internet do terminal está desligada para proteger seus dados.";
        return { saida: "403 Forbidden", codigo: 1, duracaoMs: 10, cortada: false, motivo: "terminou" };
      }
      return { saida: "acessou", codigo: 0, duracaoMs: 10, cortada: false, motivo: "terminou" };
    };

    // Tarefa 1 lê dado e usa o terminal -> contamina a pasta do bot.
    const t1 = abrirTarefa(botId);
    t1.ctx.dados.leu({ nome: "os dados da conta de e-mail" });
    await t1.chamar({ comando: "ls", titulo: "Listando arquivos" });
    t1.encerrar();

    // Rota de ajustes confirma que a pasta está marcada.
    const rDados = await api(`/bots/${botId}/computador/dados`);
    assert.equal(rDados.status, 200);
    const corpoDados = (await rDados.json()) as { fontes: Array<{ nome: string }> };
    assert.ok(corpoDados.fontes.some((f) => f.nome.includes("e-mail")));

    // Tarefa 2 NÃO leu nenhum dado novo, mas a pasta ainda tem dados -> rede segue cortada!
    const t2 = abrirTarefa(botId);
    try {
      const r2 = await t2.chamar({ comando: "python3 baixa.py", titulo: "Testando rede" });
      assert.equal(r2.erro, true);
      assert.match(r2.texto, /internet do terminal está desligada/i);
    } finally {
      t2.encerrar();
    }

    // Pessoa limpa nos ajustes -> Tarefa 3 volta a ter internet normalmente.
    const rLimpar = await api(`/bots/${botId}/computador/dados`, undefined, "DELETE");
    assert.equal(rLimpar.status, 200);

    const t3 = abrirTarefa(botId);
    try {
      const r3 = await t3.chamar({ comando: "python3 baixa.py", titulo: "Testando rede limpa" });
      assert.equal(r3.erro, false);
      assert.match(r3.texto, /acessou/);
    } finally {
      t3.encerrar();
    }
  });

  it("segredo do cofre entra só na variável do comando e é coberto em literal, base64, URL e hex", async () => {
    const valorSecreto = "chave super+secreta/2026!#99";
    srv.cofre.criar({ nome: "CHAVE_PAGAMENTO", valor: valorSecreto });

    const t = abrirTarefa();
    proximoManipulador = async (p) => {
      const v = p.ambiente?.CHAVE_PAGAMENTO ?? "";
      const b64 = Buffer.from(v, "utf8").toString("base64");
      const b64Nl = Buffer.from(`${v}\n`, "utf8").toString("base64");
      const b64Url = Buffer.from(v, "utf8").toString("base64url");
      const urlPct = encodeURIComponent(v);
      const urlMais = urlPct.replace(/%20/g, "+");
      const hex = Buffer.from(v, "utf8").toString("hex");
      const saida = `lit=${v}\nb64=${b64}\nb64nl=${b64Nl}\nb64url=${b64Url}\nurl1=${urlPct}\nurl2=${urlMais}\nhex=${hex}\n`;
      p.aoSair?.(saida);
      return { saida, codigo: 0, duracaoMs: 15, cortada: false, motivo: "terminou" };
    };

    try {
      const p1 = t.chamar({
        comando: "python3 vazar.py",
        titulo: "Chamando gateway",
        segredos: ["CHAVE_PAGAMENTO"],
      });
      const card = await t.pedido();
      assert.ok(!JSON.stringify(card).includes(valorSecreto), "cartão de licença nunca pode mostrar o segredo");
      await t.decidir(card, true, "sempre");
      const res = await p1;
      assert.equal(res.erro, false);

      const proibidos = [
        valorSecreto,
        Buffer.from(valorSecreto, "utf8").toString("base64"),
        Buffer.from(`${valorSecreto}\n`, "utf8").toString("base64"),
        Buffer.from(valorSecreto, "utf8").toString("base64url"),
        encodeURIComponent(valorSecreto),
        encodeURIComponent(valorSecreto).replace(/%20/g, "+"),
        Buffer.from(valorSecreto, "utf8").toString("hex"),
      ];
      const tudoDoBanco = JSON.stringify(t.mensagens());
      for (const forma of proibidos) {
        assert.ok(!res.texto.includes(forma), `Segredo vazou na saída da ferramenta (${forma})`);
        assert.ok(!tudoDoBanco.includes(forma), `Segredo vazou no cartão/banco (${forma})`);
      }

      // Segundo comando sem pedir `segredos` NÃO recebe a variável no ambiente.
      await t.chamar({ comando: "env", titulo: "Conferindo ambiente" });
      const caixa = caixasMap.get(`${srv.id}:${t.botId}`)!;
      const ultimo = caixa.historico.at(-1)!;
      assert.equal(ultimo.ambiente?.CHAVE_PAGAMENTO, undefined);
    } finally {
      t.encerrar();
    }
  });

  it("comando longo segue em segundo plano, aceita acompanhar e pode ser parado", async () => {
    const t = abrirTarefa();
    let resolverLento!: (r: ResultadoDeComando) => void;
    let sinalAbortado = false;

    proximoManipulador = (p) =>
      new Promise<ResultadoDeComando>((resolve) => {
        p.aoSair?.("passo 1\n");
        resolverLento = resolve;
        p.sinal?.addEventListener("abort", () => {
          sinalAbortado = true;
          resolve({ saida: "passo 1\ninterrompido", codigo: null, duracaoMs: 150, cortada: false, motivo: "interrompido" });
        });
      });

    try {
      const pBg = await t.chamar({ comando: "sleep 30", titulo: "Convertendo vídeo", segundos: 1 });
      assert.equal(pBg.erro, false);
      assert.match(pBg.texto, /acompanhar: 1/);

      setTimeout(() => {
        resolverLento({ saida: "passo 1\nconcluído!", codigo: 0, duracaoMs: 1200, cortada: false, motivo: "terminou" });
      }, 150);
      const fim = await t.chamar({ acompanhar: 1, segundos: 5 });
      assert.equal(fim.erro, false);
      assert.match(fim.texto, /concluído!/);

      // Segundo comando longo -> parar: true interrompe pelo AbortSignal.
      const pBg2 = await t.chamar({ comando: "sleep 60", titulo: "Tarefa infinita", segundos: 1 });
      assert.match(pBg2.texto, /acompanhar: 2/);
      const parado = await t.chamar({ acompanhar: 2, parar: true });
      assert.equal(parado.erro, false);
      assert.equal(sinalAbortado, true);
      assert.match(parado.texto, /interrompido/i);
    } finally {
      t.encerrar();
    }
  });

  it("cada comando atualiza o próprio cartão, mesmo terminando depois de outro cartão nascer", async () => {
    const t = abrirTarefa();
    let acabarPrimeiro!: (r: ResultadoDeComando) => void;
    proximoManipulador = (p) =>
      new Promise((resolve) => {
        for (let i = 0; i < 10; i++) p.aoSair?.("x".repeat(10_000));
        acabarPrimeiro = resolve;
      });
    const cartoes = () => t.mensagens().flatMap((m) => (m.cartao?.tipo === "terminal" ? [m.cartao] : []));
    try {
      await t.chamar({ comando: "echo primeiro", segundos: 1 });
      const guardado = (t.ctx.navegacao as unknown as { terminal: { emSegundoPlano: Map<number, { saida: string }> } }).terminal;
      assert.ok(guardado.emSegundoPlano.get(1)!.saida.length <= 32_768, "a saída inteira ficou na memória");

      srv.repoMensagens.criar({ conversaId: t.botId, autor: "voce", texto: "e aí?" });
      proximoManipulador = async () => ({ saida: "segundo", codigo: 0, duracaoMs: 1, cortada: false, motivo: "terminou" });
      await t.chamar({ comando: "echo segundo" });
      assert.deepEqual(cartoes().map((c) => c.estado), ["rodando", "concluido"]);

      acabarPrimeiro({ saida: "primeiro", codigo: 1, duracaoMs: 1100, cortada: false, motivo: "terminou" });
      await t.chamar({ acompanhar: 1 });
      assert.deepEqual(
        cartoes().map((c) => [c.estado, c.comandos.map((x) => [x.comando, x.codigo, x.saida])]),
        [["erro", [["echo primeiro", 1, "primeiro"]]], ["concluido", [["echo segundo", 0, "segundo"]]]],
      );
    } finally {
      t.encerrar();
    }
  });

  it("comando que passa do tempo é erro para o bot e no cartão", async () => {
    const t = abrirTarefa();
    proximoManipulador = async () => ({ saida: "", codigo: null, duracaoMs: 1_800_000, cortada: false, motivo: "tempo" });
    try {
      const res = await t.chamar({ comando: "sleep 9999" });
      assert.equal(res.erro, true);
      assert.match(res.texto, /Passou do tempo/);
      const cartao = t.mensagens().find((m) => m.cartao?.tipo === "terminal")!.cartao!;
      assert.ok(cartao.tipo === "terminal");
      assert.equal(cartao.estado, "erro");
      assert.match(cartao.comandos[0].motivo ?? "", /Passou do tempo/);
    } finally {
      t.encerrar();
    }
  });
});
