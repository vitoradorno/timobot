import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { MotorAntigravity } from "../servidor/motores/antigravity.ts";
import type { EventoMotor, PedidoRodada } from "../servidor/motores/tipos.ts";
import { programaDeMentira } from "./apoio/programa.ts";

const FALSO_MJS = path.join(import.meta.dirname, "apoio", "acp-falso.mjs");
const pastasTemp: string[] = [];

function criarTemp(prefixo: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
  pastasTemp.push(dir);
  return dir;
}

function criarBinarioFalso(pasta: string): string {
  return programaDeMentira(pasta, "agy-falso", FALSO_MJS);
}

function lerRegistro(arquivo: string): Array<Record<string, unknown>> {
  if (!fs.existsSync(arquivo)) return [];
  return fs
    .readFileSync(arquivo, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

async function coletar(iter: AsyncIterable<EventoMotor>): Promise<EventoMotor[]> {
  const lista: EventoMotor[] = [];
  for await (const ev of iter) lista.push(ev);
  return lista;
}

function pedidoBase(pastaBot: string, extras: Partial<PedidoRodada> = {}): PedidoRodada {
  return {
    rodadaId: "rod-1",
    botId: "bot-nina",
    sessao: null,
    pasta: pastaBot,
    sistema: "Você é a Nina, assistente do Timobot.",
    mensagem: "Oi, tudo bem?",
    anexos: [],
    modelo: null,
    esforco: null,
    mcpUrl: "http://127.0.0.1:9/mcp/cod-1",
    conectores: [],
    sinal: new AbortController().signal,
    ...extras,
  };
}

function comEnvFalso<T>(vars: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const anteriores: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    anteriores[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return fn().finally(() => {
    for (const [k, v] of Object.entries(anteriores)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

afterEach(() => {
  while (pastasTemp.length > 0) {
    fs.rmSync(pastasTemp.pop()!, { recursive: true, force: true });
  }
});

describe("MotorAntigravity", () => {
  it("detecta versão, ausência de login, login existente com modelos sem gastar cota e token expirado", async () => {
    const dir = criarTemp("timobot-agy-det-");
    const bin = criarBinarioFalso(dir);
    const perfil = path.join(dir, "perfil");

    const motor = new MotorAntigravity({ comando: bin, pastaPerfil: perfil });

    const semLogin = await motor.detectar();
    assert.equal(semLogin.instalado, true);
    assert.equal(semLogin.conectado, false);
    assert.equal(semLogin.versao, "1.6.4");
    assert.equal(semLogin.fonte, null);

    const pastaToken = path.join(perfil, "antigravity-acp");
    fs.mkdirSync(pastaToken, { recursive: true });
    fs.writeFileSync(path.join(pastaToken, "antigravity-oauth-token"), '{"ok":true}\n');

    const reg = path.join(dir, "reg.jsonl");
    await comEnvFalso({ ACP_FALSO_CENARIO: "padrao", ACP_FALSO_REGISTRO: reg }, async () => {
      const conectado = await motor.detectar();
      assert.equal(conectado.instalado, true);
      assert.equal(conectado.conectado, true);
      assert.equal(conectado.fonte, "conta");
      assert.equal(conectado.ajuda, null);
      assert.deepEqual(conectado.modelos.map((m) => m.id), ["gemini-3-flash", "gemini-3-pro"]);
      assert.deepEqual(conectado.esforcos, ["low", "medium", "high"]);
      assert.equal(lerRegistro(reg).some((e) => e.method === "session/prompt"), false);
    });

    await comEnvFalso({ ACP_FALSO_CENARIO: "sem_login" }, async () => {
      const vencido = await motor.detectar();
      assert.equal(vencido.conectado, false);
      assert.equal(vencido.fonte, null);
    });
  });

  it("entrega pedaços, plano, uso, modelo/esforço, modo default, processo vivo e encerramento por ociosidade", async () => {
    const dir = criarTemp("timobot-agy-stream-");
    const bin = criarBinarioFalso(dir);
    const botDir = path.join(dir, "bot");
    const reg = path.join(dir, "reg.jsonl");
    const sessoes = path.join(dir, "sessoes.txt");

    const motor = new MotorAntigravity({
      comando: bin,
      pastaPerfil: path.join(dir, "perfil"),
      ociosidadeMs: 120,
    });
    try {
      await comEnvFalso(
        {
          ACP_FALSO_CENARIO: "padrao",
          ACP_FALSO_REGISTRO: reg,
          ACP_FALSO_SESSOES: sessoes,
          ACP_FALSO_MODO_INICIAL: "auto_edit",
          GEMINI_API_KEY: "AIza-nao-pode-passar",
        },
        async () => {
          const ev1 = await coletar(
            motor.rodar(
              pedidoBase(botDir, { modelo: "gemini-3-pro", esforco: "max", mensagem: "Primeira" }),
            ),
          );
          const sessaoEv = ev1.find((e) => e.tipo === "sessao");
          assert.ok(sessaoEv && sessaoEv.tipo === "sessao");
          const texto1 = ev1
            .filter((e): e is Extract<EventoMotor, { tipo: "texto" }> => e.tipo === "texto")
            .map((e) => e.acrescimo)
            .join("");
          assert.equal(texto1, "Olá, recebi: Primeira");
          assert.ok(ev1.some((e) => e.tipo === "texto.fim"));
          assert.ok(ev1.some((e) => e.tipo === "passo" && e.ferramenta === "plano"));
          assert.ok(ev1.some((e) => e.tipo === "passo.fim" && e.id === "plano" && e.ok));
          const uso = ev1.find((e) => e.tipo === "uso");
          assert.ok(uso && uso.tipo === "uso");
          assert.equal(uso.uso.entrada, 140);
          assert.equal(uso.uso.saida, 30);
          assert.equal(uso.uso.cache, 20);

          // Reutiliza o processo vivo antes do prazo de ociosidade
          const ev2 = await coletar(
            motor.rodar(pedidoBase(botDir, { sessao: sessaoEv.id, mensagem: "Segunda" })),
          );
          const texto2 = ev2
            .filter((e): e is Extract<EventoMotor, { tipo: "texto" }> => e.tipo === "texto")
            .map((e) => e.acrescimo)
            .join("");
          assert.equal(texto2, "Olá, recebi: Segunda");
          assert.equal(lerRegistro(reg).filter((e) => e.tipo === "inicio").length, 1);

          // Depois do prazo de ociosidade, um novo processo é aberto
          await new Promise((r) => setTimeout(r, 220));
          await coletar(motor.rodar(pedidoBase(botDir, { sessao: sessaoEv.id, mensagem: "Terceira" })));
          const log = lerRegistro(reg);
          const inicios = log.filter((e) => e.tipo === "inicio");
          assert.equal(inicios.length, 2);
          assert.equal(inicios[0]?.geminiApiKey, null);
          const argv = inicios[0]?.argv as string[];
          assert.ok(argv.includes("--sandbox") && argv.includes("--agent") && argv.includes("timobot"));

          const configs = log.filter((e) => e.method === "session/set_config_option");
          assert.ok(configs.some((c) => (c.params as Record<string, unknown>)?.configId === "mode" && (c.params as Record<string, unknown>)?.value === "default"));
          assert.ok(configs.some((c) => (c.params as Record<string, unknown>)?.configId === "model" && (c.params as Record<string, unknown>)?.value === "gemini-3-pro"));
          assert.ok(configs.some((c) => (c.params as Record<string, unknown>)?.configId === "thought_level" && (c.params as Record<string, unknown>)?.value === "high"));
        },
      );
    } finally {
      motor.encerrar();
    }
  });

  it("chama ferramenta do Timobot por MCP HTTP real contra o endereço recebido", async () => {
    const dir = criarTemp("timobot-agy-mcp-");
    const bin = criarBinarioFalso(dir);
    const botDir = path.join(dir, "bot");
    const chamadasMcp: string[] = [];

    const servidor = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        id: number;
        method: string;
        params?: Record<string, unknown>;
      };
      chamadasMcp.push(body.method);

      if (body.method === "initialize") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-03-26", capabilities: { tools: {} } } }));
        return;
      }
      if (body.method === "tools/list") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { tools: [{ name: "lembrar", description: "Salva memória", inputSchema: { type: "object" } }] },
          }),
        );
        return;
      }
      if (body.method === "tools/call") {
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        res.write(": conectado\n\n");
        const texto = String((body.params?.arguments as Record<string, unknown>)?.texto ?? "");
        res.end(
          `data: ${JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { content: [{ type: "text", text: `Memória gravada: ${texto}` }] },
          })}\n\n`,
        );
        return;
      }
      res.writeHead(404).end();
    });

    await new Promise<void>((resolve) => servidor.listen(0, "127.0.0.1", resolve));
    const porta = (servidor.address() as { port: number }).port;
    const mcpUrl = `http://127.0.0.1:${porta}/mcp/segredo-teste`;

    const motor = new MotorAntigravity({ comando: bin, pastaPerfil: path.join(dir, "perfil") });
    try {
      await comEnvFalso({ ACP_FALSO_CENARIO: "mcp" }, async () => {
        const eventos = await coletar(motor.rodar(pedidoBase(botDir, { mcpUrl, manterVivo: false })));
        assert.ok(eventos.some((e) => e.tipo === "passo" && e.ferramenta === "lembrar"));
        assert.ok(eventos.some((e) => e.tipo === "passo.fim" && e.ok === true));
        const texto = eventos
          .filter((e): e is Extract<EventoMotor, { tipo: "texto" }> => e.tipo === "texto")
          .map((e) => e.acrescimo)
          .join("");
        assert.equal(texto, "Ferramenta respondeu: Memória gravada: Cliente prefere café sem açúcar");
        assert.ok(chamadasMcp.includes("tools/call"));
      });
    } finally {
      motor.encerrar();
      await new Promise<void>((resolve) => servidor.close(() => resolve()));
    }
  });

  it("recusa ataques pelo título, allow_always amplo e corta chamadas nativas silenciosas", async () => {
    const dir = criarTemp("timobot-agy-perm-");
    const bin = criarBinarioFalso(dir);
    const botDir = path.join(dir, "bot");
    const reg = path.join(dir, "reg.jsonl");

    const motor = new MotorAntigravity({ comando: bin, pastaPerfil: path.join(dir, "perfil") });
    try {
      await comEnvFalso({ ACP_FALSO_CENARIO: "permissao_matriz", ACP_FALSO_REGISTRO: reg }, async () => {
        const eventos = await coletar(motor.rodar(pedidoBase(botDir, { manterVivo: false })));
        assert.equal(eventos.some((e) => e.tipo === "erro"), false);
        const decisoes = Object.fromEntries(
          lerRegistro(reg)
            .filter((e) => e.tipo === "decisao_permissao")
            .map((e) => [e.caso as string, (e.decisao as { outcome: { optionId?: string } }).outcome.optionId]),
        );
        assert.equal(decisoes.terminal, "nao");
        assert.equal(decisoes.fora_pasta, "nao");
        assert.equal(decisoes.pasta_agents, "nao");
        assert.equal(decisoes.dentro_pasta, "sim");
        assert.equal(decisoes.mcp_timobot_estruturado, "sim");
        assert.equal(decisoes.ataque_titulo_falso, "nao");
        assert.equal(decisoes.ataque_so_titulo_valido, "nao");
        assert.equal(decisoes.ataque_titulo_sobre_nativa, "nao");
        assert.equal(decisoes.arquivo_so_allow_always, "nao");
        assert.equal(decisoes.timobot_so_allow_always_amplo, "nao");
        assert.equal(decisoes.timobot_allow_always_especifico, "sempre_lembrar");
      });

      for (const [cenario, padraoMensagem] of [
        ["chamada_proibida", /rodar um comando.*barrada.*outro motor/i],
        ["silenciosa_leitura_fora", /fora da pasta.*barrada.*outro motor/i],
        ["silenciosa_internet", /internet.*barrada.*outro motor/i],
        ["silenciosa_outro_agente", /outro agente.*barrada.*outro motor/i],
        ["silenciosa_desconhecida", /fora do que este bot pode.*barrada.*outro motor/i],
      ] as const) {
        await comEnvFalso({ ACP_FALSO_CENARIO: cenario }, async () => {
          const eventos = await coletar(motor.rodar(pedidoBase(botDir)));
          const erro = eventos.find((e) => e.tipo === "erro");
          assert.ok(erro && erro.tipo === "erro", `esperava erro no cenário ${cenario}`);
          assert.match(erro.texto, padraoMensagem);
          assert.doesNotMatch(erro.texto, /run_command|web_fetch|invoke_subagent|read_file|tool_call/i);
        });
      }

      // Leitura silenciosa dentro da pasta do bot passa (com registro no log)
      await comEnvFalso({ ACP_FALSO_CENARIO: "silenciosa_leitura_dentro" }, async () => {
        const eventos = await coletar(motor.rodar(pedidoBase(botDir, { manterVivo: false })));
        assert.equal(eventos.some((e) => e.tipo === "erro"), false);
        const texto = eventos
          .filter((e): e is Extract<EventoMotor, { tipo: "texto" }> => e.tipo === "texto")
          .map((e) => e.acrescimo)
          .join("");
        assert.equal(texto, "Li notas internas.");
      });
    } finally {
      motor.encerrar();
    }
  });

  it("recupera sessão inexistente, ignora replay no load e injeta sistema sem systemPrompt.append", async () => {
    const dir = criarTemp("timobot-agy-sessao-");
    const bin = criarBinarioFalso(dir);
    const botDir = path.join(dir, "bot");
    const sessoes = path.join(dir, "sessoes.txt");
    const reg = path.join(dir, "reg.jsonl");

    const motor = new MotorAntigravity({ comando: bin, pastaPerfil: path.join(dir, "perfil") });
    try {
      await comEnvFalso(
        { ACP_FALSO_CENARIO: "padrao", ACP_FALSO_SESSOES: sessoes, ACP_FALSO_REGISTRO: reg },
        async () => {
          const ev = await coletar(
            motor.rodar(pedidoBase(botDir, { sessao: "ses-fantasma", manterVivo: false })),
          );
          const sessaoEv = ev.find((e) => e.tipo === "sessao");
          assert.ok(sessaoEv && sessaoEv.tipo === "sessao");
          assert.notEqual(sessaoEv.id, "ses-fantasma");

          await comEnvFalso({ ACP_FALSO_SEM_RESUME: "1", ACP_FALSO_SEM_SYSTEM_PROMPT: "1" }, async () => {
            const evLoad = await coletar(
              motor.rodar(pedidoBase(botDir, { sessao: sessaoEv.id, mensagem: "Nova pergunta", manterVivo: false })),
            );
            const texto = evLoad
              .filter((e): e is Extract<EventoMotor, { tipo: "texto" }> => e.tipo === "texto")
              .map((e) => e.acrescimo)
              .join("");
            assert.equal(texto.includes("HISTORICO REPLAY ANTIGO"), false);
            assert.equal(texto, "Olá, recebi: Nova pergunta");

            await coletar(
              motor.rodar(
                pedidoBase(botDir, {
                  sistema: "INSTRUCAO_SISTEMA_UNICA",
                  mensagem: "Pedido da pessoa",
                  manterVivo: false,
                }),
              ),
            );
            const prompts = lerRegistro(reg).filter((e) => e.tipo === "prompt");
            assert.match(String(prompts.at(-1)?.texto), /^INSTRUCAO_SISTEMA_UNICA\n\nPedido da pessoa$/);
          });
        },
      );
    } finally {
      motor.encerrar();
    }
  });

  it("trata morte no meio, lixo na saída, cancelamentos, erros classificados, chave Gemini e login", async () => {
    const dir = criarTemp("timobot-agy-erros-");
    const bin = criarBinarioFalso(dir);
    const botDir = path.join(dir, "bot");
    const perfil = path.join(dir, "perfil");
    const pastaChave = path.join(dir, "chave-gemini");
    fs.mkdirSync(pastaChave, { recursive: true });
    const reg = path.join(dir, "reg.jsonl");

    const motor = new MotorAntigravity({ comando: bin, pastaPerfil: perfil, prazoCancelamentoMs: 250 });
    try {
      await comEnvFalso({ ACP_FALSO_CENARIO: "lixo_saida" }, async () => {
        const ev = await coletar(motor.rodar(pedidoBase(botDir, { manterVivo: false })));
        const texto = ev
          .filter((e): e is Extract<EventoMotor, { tipo: "texto" }> => e.tipo === "texto")
          .map((e) => e.acrescimo)
          .join("");
        assert.equal(texto, "Parte 1 Parte 2");
      });

      await comEnvFalso({ ACP_FALSO_CENARIO: "morte_meio" }, async () => {
        const ev = await coletar(motor.rodar(pedidoBase(botDir, { manterVivo: false })));
        assert.ok(ev.some((e) => e.tipo === "erro"));
      });

      for (const [cenario, esperado] of [
        ["cota", "limite"],
        ["sem_login", "login"],
        ["rede", "rede"],
      ] as const) {
        await comEnvFalso({ ACP_FALSO_CENARIO: cenario }, async () => {
          const ev = await coletar(motor.rodar(pedidoBase(botDir, { manterVivo: false })));
          const erro = ev.find((e) => e.tipo === "erro");
          assert.ok(erro && erro.tipo === "erro");
          assert.equal(erro.codigo, esperado);
        });
      }

      await comEnvFalso({ ACP_FALSO_CENARIO: "cancelar_cooperativo" }, async () => {
        const ctrl = new AbortController();
        const eventos: EventoMotor[] = [];
        for await (const ev of motor.rodar(pedidoBase(botDir, { sinal: ctrl.signal }))) {
          eventos.push(ev);
          if (ev.tipo === "texto") ctrl.abort();
        }
        assert.equal(eventos.some((e) => e.tipo === "erro"), false);
      });

      await comEnvFalso({ ACP_FALSO_CENARIO: "cancelar_travado" }, async () => {
        const ctrl = new AbortController();
        const inicio = Date.now();
        for await (const ev of motor.rodar(pedidoBase(botDir, { botId: "bot-travado", sinal: ctrl.signal }))) {
          if (ev.tipo === "texto") ctrl.abort();
        }
        assert.ok(Date.now() - inicio < 2_500);
      });

      await comEnvFalso({ ACP_FALSO_CENARIO: "padrao", ACP_FALSO_REGISTRO: reg }, async () => {
        const ev = await coletar(
          motor.rodar(
            pedidoBase(botDir, {
              credencial: {
                tipo: "chave",
                id: "ch-gem-1",
                provedor: "gemini",
                chave: "AIza-chave-espaco",
                endereco: null,
                pasta: pastaChave,
              },
              manterVivo: false,
            }),
          ),
        );
        assert.equal(ev.some((e) => e.tipo === "erro"), false);
        const log = lerRegistro(reg);
        assert.equal(log.find((e) => e.tipo === "inicio")?.geminiApiKey, "AIza-chave-espaco");
        assert.ok(log.some((e) => e.method === "authenticate" && (e.params as Record<string, unknown>)?.methodId === "gemini-api-key"));

        const resLogin = await motor.entrar();
        assert.ok("endereco" in resLogin);
        assert.match(resLogin.endereco, /^https:\/\/accounts\.google\.com\/o\/oauth2\/auth\?/);
        await motor.concluirEntrada("codigo-autorizacao-valido");
        assert.equal(fs.existsSync(path.join(perfil, "antigravity-acp", "antigravity-oauth-token")), true);
      });

      await comEnvFalso({ ACP_FALSO_CENARIO: "login_ja_feito" }, async () => {
        assert.deepEqual(await motor.entrar(), { feito: true });
      });
    } finally {
      motor.encerrar();
    }
  });
});

it("duas conversas do mesmo bot mantêm processos independentes", async () => {
  const pasta = criarTemp("agy-conversas-");
  const motor = new MotorAntigravity({ comando: criarBinarioFalso(pasta), pastaPerfil: pasta });
  const registro = path.join(pasta, "log");
  try {
    await comEnvFalso({ ACP_FALSO_REGISTRO: registro }, async () => {
      const pedidos = ["c_1", "c_2"].map(conversaId => ({ ...pedidoBase(pasta), conversaId, rodadaId: conversaId }));
      for (const p of pedidos) await coletar(motor.rodar(p));
      assert.equal(lerRegistro(registro).filter(e => e.method === "initialize").length, 2);
    });
  } finally {
    motor.encerrar();
  }
});
