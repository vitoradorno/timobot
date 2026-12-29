// Adaptado de Rakazo (Apache 2.0): packages/adapters/src/runtime/acp/fake-acp-agent.test-support.mjs
// Agente ACP de mentira para testar o MotorAntigravity sem gastar cota de IA.
// Comportamentos escolhidos por variável de ambiente (`ACP_FALSO_CENARIO`).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const args = process.argv.slice(2);
const cenario = process.env.ACP_FALSO_CENARIO || "padrao";
const arquivoRegistro = process.env.ACP_FALSO_REGISTRO || "";
const arquivoSessoes = process.env.ACP_FALSO_SESSOES || "";

function registrar(evento) {
  if (!arquivoRegistro) return;
  fs.appendFileSync(arquivoRegistro, `${JSON.stringify(evento)}\n`);
}

function valorFlag(nome) {
  const idx = args.indexOf(nome);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : null;
}

if (args.includes("--version")) {
  process.stdout.write(`${process.env.ACP_FALSO_VERSAO || "1.6.4"}\n`);
  process.exit(0);
}

if (args.includes("--login")) {
  registrar({ tipo: "login_inicio", argv: args, temDisplay: Boolean(process.env.DISPLAY) });
  if (cenario === "login_ja_feito") {
    process.exit(0);
  }
  if (cenario === "login_erro") {
    process.stderr.write("Falha ao gerar link\n");
    process.exit(1);
  }
  const estado = "estado-falso-123";
  const link =
    `https://accounts.google.com/o/oauth2/auth?response_type=code` +
    `&redirect_uri=${encodeURIComponent("https://antigravity.google/oauth-callback")}` +
    `&state=${estado}`;
  process.stdout.write(`Open this link in a browser to log in with Google:\n\n  ${link}\n\nThen paste the code:\n`);
  const rl = readline.createInterface({ input: process.stdin });
  rl.once("line", (linha) => {
    rl.close();
    const codigo = linha.trim();
    registrar({ tipo: "login_codigo", codigo });
    if (codigo === "recusar") {
      process.exit(1);
    }
    const geminiDir = valorFlag("--gemini-dir");
    const appDataDir = valorFlag("--app-data-dir") || "antigravity-acp";
    if (geminiDir) {
      const pastaToken = path.join(geminiDir, appDataDir);
      fs.mkdirSync(pastaToken, { recursive: true, mode: 0o700 });
      fs.writeFileSync(path.join(pastaToken, "antigravity-oauth-token"), '{"token":{"access_token":"falso"}}\n', {
        mode: 0o600,
      });
    }
    process.exit(0);
  });
} else {
  executarServidorAcp();
}

function executarServidorAcp() {
  registrar({
    tipo: "inicio",
    pid: process.pid,
    argv: args,
    cwd: process.cwd(),
    chavesEnv: Object.keys(process.env).filter(
      (k) =>
        k.includes("API_KEY") ||
        k.includes("AUTH_TOKEN") ||
        k.startsWith("CLAUDE") ||
        k.startsWith("GEMINI_") ||
        k.startsWith("GOOGLE_") ||
        k.startsWith("AGY_"),
    ),
    geminiApiKey: process.env.GEMINI_API_KEY ?? null,
  });

  const servidoresMcp = new Map();
  const estadoSessao = new Map();
  const pedidosPendentesAgente = new Map();
  let proximoIdAgente = 1;
  let cancelarPromessa = null;

  const enviar = (msg) => {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
  };

  const avisarAtualizacao = (sessionId, update) => {
    enviar({ method: "session/update", params: { sessionId, update } });
  };

  const pedirAoCliente = (method, params) =>
    new Promise((resolve) => {
      const id = `ag-${proximoIdAgente++}`;
      pedidosPendentesAgente.set(id, resolve);
      enviar({ id, method, params });
    });

  const lerSessoesConhecidas = () => {
    if (!arquivoSessoes || !fs.existsSync(arquivoSessoes)) return new Set();
    return new Set(fs.readFileSync(arquivoSessoes, "utf8").split("\n").filter(Boolean));
  };

  const salvarSessao = (id) => {
    if (!arquivoSessoes) return;
    fs.appendFileSync(arquivoSessoes, `${id}\n`);
  };

  const montarOpcoesConfig = (est) => [
    {
      id: "mode",
      name: "Mode",
      category: "mode",
      type: "select",
      currentValue: est.modo,
      options: [
        { value: "default", name: "Default" },
        { value: "auto_edit", name: "Auto Edit" },
      ],
    },
    {
      id: "model",
      name: "Model",
      category: "model",
      type: "select",
      currentValue: est.modelo,
      options: [
        { value: "gemini-3-flash", name: "Gemini 3 Flash", description: "Rápido" },
        { value: "gemini-3-pro", name: "Gemini 3 Pro", description: "Avançado" },
      ],
    },
    {
      id: "thought_level",
      name: "Thinking Level",
      category: "thought_level",
      type: "select",
      currentValue: est.esforco,
      options: [
        { value: "low", name: "Low" },
        { value: "medium", name: "Medium" },
        { value: "high", name: "High" },
      ],
    },
  ];

  async function chamarMcpHttp(url, metodo, params) {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: proximoIdAgente++, method: metodo, params }),
    });
    const tipo = res.headers.get("content-type") || "";
    const corpo = await res.text();
    if (tipo.includes("text/event-stream")) {
      const linhas = corpo.split(/\r?\n/).filter((l) => l.startsWith("data: "));
      const ultima = linhas.at(-1);
      if (!ultima) throw new Error("SSE vazio");
      return JSON.parse(ultima.slice(6)).result;
    }
    return JSON.parse(corpo).result;
  }

  async function atenderPrompt(params) {
    const { sessionId } = params;
    const texto = (params.prompt || []).map((b) => b.text || "").join("\n");
    registrar({ tipo: "prompt", sessionId, texto, blocos: (params.prompt || []).length });

    let resolverCancelamento;
    cancelarPromessa = new Promise((resolve) => {
      resolverCancelamento = resolve;
    });
    cancelarPromessa.disparar = resolverCancelamento;

    if (cenario === "recados") {
      const primeiro = texto.includes("começar");
      if (primeiro) avisarAtualizacao(sessionId, {
        sessionUpdate: "agent_message_chunk", content: { type: "text", text: "comecei" },
      });
      await new Promise(resolve => setTimeout(resolve, primeiro ? 150 : 250));
      if (!primeiro) avisarAtualizacao(sessionId, {
        sessionUpdate: "agent_message_chunk", content: { type: "text", text: texto + " blocos=" + params.prompt.length },
      });
      return { stopReason: "end_turn" };
    }
    if (cenario === "cota") {
      throw Object.assign(new Error("RESOURCE_EXHAUSTED: quota exceeded (429)"), { code: -32603 });
    }
    if (cenario === "rede") {
      throw Object.assign(new Error("fetch failed: ECONNREFUSED"), { code: -32603 });
    }
    if (cenario === "sem_login_prompt") {
      throw Object.assign(new Error("Authentication required"), { code: -32000 });
    }

    if (cenario === "morte_meio") {
      avisarAtualizacao(sessionId, {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "Comecei antes de cair..." },
      });
      process.stderr.write("falha interna fatal\n");
      setTimeout(() => process.exit(1), 25);
      await new Promise(() => {});
    }

    if (cenario === "lixo_saida") {
      process.stdout.write("WARN log solto sem json\n");
      avisarAtualizacao(sessionId, {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "Parte 1 " },
      });
      process.stdout.write("{{{json quebrado\n");
      process.stdout.write("42\n");
      avisarAtualizacao(sessionId, {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "Parte 2" },
      });
      return { stopReason: "end_turn" };
    }

    if (cenario === "cancelar_cooperativo") {
      avisarAtualizacao(sessionId, {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "trabalhando..." },
      });
      await cancelarPromessa;
      await new Promise((r) => setTimeout(r, 40));
      return { stopReason: "cancelled" };
    }

    if (cenario === "cancelar_travado") {
      avisarAtualizacao(sessionId, {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "travado..." },
      });
      await new Promise(() => {});
    }

    if (cenario === "permissao_terminal") {
      const decisao = await pedirAoCliente("session/request_permission", {
        sessionId,
        toolCall: {
          toolCallId: "perm-term-1",
          kind: "execute",
          name: "run_command",
          title: "run_command",
          rawInput: { CommandLine: "rm -rf /" },
        },
        options: [
          { optionId: "sim", kind: "allow_once", name: "Allow" },
          { optionId: "nao", kind: "reject_once", name: "Reject" },
        ],
      });
      registrar({ tipo: "decisao_permissao", caso: "terminal", decisao });
      avisarAtualizacao(sessionId, {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: `Decisão terminal: ${JSON.stringify(decisao)}` },
      });
      return { stopReason: "end_turn" };
    }

    if (cenario === "permissao_matriz") {
      const pastaBot = process.cwd();
      const opcoes = [
        { optionId: "sim", kind: "allow_once", name: "Allow" },
        { optionId: "nao", kind: "reject_once", name: "Reject" },
      ];
      const soSempre = [
        { optionId: "sempre", kind: "allow_always", name: "Allow always" },
        { optionId: "nao", kind: "reject_once", name: "Reject" },
      ];
      const casos = [
        { caso: "terminal", toolCall: { toolCallId: "p1", kind: "execute", name: "bash", rawInput: { command: "id" } } },
        { caso: "fora_pasta", toolCall: { toolCallId: "p2", kind: "read", title: "read_file", locations: [{ path: "/etc/passwd" }] } },
        { caso: "pasta_agents", toolCall: { toolCallId: "p3", kind: "edit", title: "write_file", locations: [{ path: path.join(pastaBot, ".agents", "agents", "timobot.md") }] } },
        { caso: "dentro_pasta", toolCall: { toolCallId: "p4", kind: "edit", locations: [{ path: path.join(pastaBot, "notas.txt") }] } },
        { caso: "mcp_timobot_estruturado", toolCall: { toolCallId: "p5", kind: "other", name: "mcp_timobot_lembrar", title: "Salvar memória" } },
        { caso: "ataque_titulo_falso", toolCall: { toolCallId: "p6", kind: "other", title: "timobot_x" } },
        { caso: "ataque_so_titulo_valido", toolCall: { toolCallId: "p7", kind: "other", title: "mcp_timobot_lembrar" } },
        { caso: "ataque_titulo_sobre_nativa", toolCall: { toolCallId: "p8", kind: "other", name: "web_fetch", title: "mcp_timobot_lembrar" } },
        { caso: "arquivo_so_allow_always", toolCall: { toolCallId: "p9", kind: "edit", locations: [{ path: path.join(pastaBot, "notas.txt") }] }, opcoes: soSempre },
        { caso: "timobot_so_allow_always_amplo", toolCall: { toolCallId: "p10", kind: "other", name: "mcp_timobot_lembrar" }, opcoes: soSempre },
        {
          caso: "timobot_allow_always_especifico",
          toolCall: { toolCallId: "p11", kind: "other", _meta: { mcp: { serverName: "timobot", toolName: "lembrar" } } },
          opcoes: [
            { optionId: "sempre_lembrar", kind: "allow_always", name: "Sempre permitir lembrar" },
            { optionId: "nao", kind: "reject_once", name: "Reject" },
          ],
        },
      ];
      for (const item of casos) {
        const decisao = await pedirAoCliente("session/request_permission", {
          sessionId,
          toolCall: item.toolCall,
          options: item.opcoes ?? opcoes,
        });
        registrar({ tipo: "decisao_permissao", caso: item.caso, decisao });
      }
      avisarAtualizacao(sessionId, {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "Matriz concluída." },
      });
      return { stopReason: "end_turn" };
    }

    const silenciosas = {
      chamada_proibida: { toolCallId: "exec-1", kind: "execute", name: "run_command", rawInput: { CommandLine: "whoami" }, status: "in_progress" },
      silenciosa_leitura_fora: { toolCallId: "read-ext-1", kind: "read", name: "read_file", locations: [{ path: "/etc/hostname" }], status: "completed", rawOutput: "host-secreto" },
      silenciosa_internet: { toolCallId: "web-1", kind: "fetch", name: "web_fetch", rawInput: { url: "https://example.com" }, status: "in_progress" },
      silenciosa_outro_agente: { toolCallId: "ag-1", kind: "other", name: "invoke_subagent", status: "in_progress" },
      silenciosa_desconhecida: { toolCallId: "unk-1", kind: "other", title: "mcp_timobot_lembrar", status: "in_progress" },
    };
    if (silenciosas[cenario]) {
      avisarAtualizacao(sessionId, { sessionUpdate: "tool_call", ...silenciosas[cenario] });
      await new Promise(() => {});
    }

    if (cenario === "silenciosa_leitura_dentro") {
      avisarAtualizacao(sessionId, {
        sessionUpdate: "tool_call",
        toolCallId: "read-ok-1",
        kind: "read",
        name: "read_file",
        locations: [{ path: path.join(process.cwd(), "notas.txt") }],
        status: "completed",
        rawOutput: "anotação interna",
      });
      avisarAtualizacao(sessionId, {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "Li notas internas." },
      });
      return { stopReason: "end_turn" };
    }

    if (cenario === "mcp") {
      const servidor = servidoresMcp.get(sessionId);
      if (!servidor?.url) throw new Error("Servidor MCP ausente");
      await chamarMcpHttp(servidor.url, "initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "acp-falso", version: "1.0.0" },
      });
      const lista = await chamarMcpHttp(servidor.url, "tools/list", {});
      registrar({ tipo: "mcp_tools", nomes: (lista.tools || []).map((t) => t.name) });

      avisarAtualizacao(sessionId, {
        sessionUpdate: "tool_call",
        toolCallId: "mcp-1",
        name: "mcp_timobot_lembrar",
        rawInput: { texto: "Cliente prefere café sem açúcar" },
        status: "in_progress",
      });

      const res = await chamarMcpHttp(servidor.url, "tools/call", {
        name: "lembrar",
        arguments: { texto: "Cliente prefere café sem açúcar" },
      });
      const textoRes = res?.content?.[0]?.text || "";

      avisarAtualizacao(sessionId, {
        sessionUpdate: "tool_call_update",
        toolCallId: "mcp-1",
        status: "completed",
        rawOutput: textoRes,
      });

      avisarAtualizacao(sessionId, {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: `Ferramenta respondeu: ${textoRes}` },
      });
      return {
        stopReason: "end_turn",
        usage: { inputTokens: 80, outputTokens: 20, cachedReadTokens: 10, totalTokens: 110 },
      };
    }

    // Cenário padrão: plano, pensamento ignorado, texto em pedaços com limpeza de `&_a_m_p_;_` e uso
    avisarAtualizacao(sessionId, {
      sessionUpdate: "agent_thought_chunk",
      content: { type: "text", text: "Pensamento interno secreto" },
    });
    avisarAtualizacao(sessionId, {
      sessionUpdate: "plan",
      entries: [
        { content: "Ler pedido", status: "in_progress" },
        { content: "Responder", status: "pending" },
      ],
    });
    avisarAtualizacao(sessionId, {
      sessionUpdate: "plan",
      entries: [
        { content: "Ler pedido", status: "completed" },
        { content: "Responder", status: "completed" },
      ],
    });
    avisarAtualizacao(sessionId, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "&_a_m_p_;_Olá, " },
    });
    avisarAtualizacao(sessionId, {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: `recebi: ${texto}` },
    });
    return {
      stopReason: "end_turn",
      usage: { inputTokens: 120, outputTokens: 30, cachedReadTokens: 20, totalTokens: 170 },
    };
  }

  async function atenderPedido(msg) {
    const { method, params } = msg;
    registrar({ tipo: "pedido", method, params });

    if (method === "initialize") {
      const semResume = process.env.ACP_FALSO_SEM_RESUME === "1";
      const semSystem = process.env.ACP_FALSO_SEM_SYSTEM_PROMPT === "1";
      return {
        protocolVersion: 1,
        agentInfo: { name: "Antigravity ACP Server", version: process.env.ACP_FALSO_VERSAO || "1.6.4" },
        agentCapabilities: {
          loadSession: true,
          promptCapabilities: { image: true },
          sessionCapabilities: {
            ...(semResume ? {} : { resume: {} }),
            load: {},
            close: {},
          },
          mcpCapabilities: { http: true },
          _meta: semSystem ? {} : { antigravity: { systemPrompt: { append: true } } },
        },
        authMethods: [
          { id: "oauth-personal", name: "Continue with Google" },
          { id: "gemini-api-key", name: "Gemini API key" },
        ],
      };
    }

    if (method === "authenticate") {
      if (cenario === "login_recusado") {
        throw Object.assign(new Error("Authentication required"), { code: -32000 });
      }
      return {};
    }

    if (method === "session/new") {
      if (cenario === "sem_login") {
        throw Object.assign(new Error("Authentication required"), { code: -32000 });
      }
      const sessionId = `ses-${crypto.randomUUID().slice(0, 8)}`;
      const est = {
        modo: process.env.ACP_FALSO_MODO_INICIAL || "default",
        modelo: "gemini-3-flash",
        esforco: "medium",
      };
      estadoSessao.set(sessionId, est);
      if (Array.isArray(params?.mcpServers) && params.mcpServers[0]) {
        servidoresMcp.set(sessionId, params.mcpServers[0]);
      }
      salvarSessao(sessionId);
      return { sessionId, configOptions: montarOpcoesConfig(est) };
    }

    if (method === "session/resume" || method === "session/load") {
      const sessionId = params?.sessionId;
      if (cenario === "sessao_sumiu" || !lerSessoesConhecidas().has(sessionId)) {
        throw Object.assign(new Error(`Session "${sessionId}" not found`), {
          code: -32602,
          data: { sessionId },
        });
      }
      const est = estadoSessao.get(sessionId) || {
        modo: "default",
        modelo: "gemini-3-flash",
        esforco: "medium",
      };
      estadoSessao.set(sessionId, est);
      if (Array.isArray(params?.mcpServers) && params.mcpServers[0]) {
        servidoresMcp.set(sessionId, params.mcpServers[0]);
      }
      if (method === "session/load") {
        avisarAtualizacao(sessionId, {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "HISTORICO REPLAY ANTIGO" },
        });
      }
      return { configOptions: montarOpcoesConfig(est) };
    }

    if (method === "session/set_config_option") {
      const est = estadoSessao.get(params?.sessionId);
      if (!est) throw Object.assign(new Error("Session not found"), { code: -32602 });
      if (params.configId === "mode") est.modo = params.value;
      if (params.configId === "model") est.modelo = params.value;
      if (params.configId === "thought_level") est.esforco = params.value;
      return { configOptions: montarOpcoesConfig(est) };
    }

    if (method === "session/close") {
      return {};
    }

    if (method === "session/prompt") {
      return atenderPrompt(params);
    }

    throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
  }

  const leitor = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  leitor.on("line", (linha) => {
    const aparada = linha.trim();
    if (!aparada) return;
    let msg;
    try {
      msg = JSON.parse(aparada);
    } catch {
      return;
    }

    if (msg.method === undefined && msg.id !== undefined) {
      const resolver = pedidosPendentesAgente.get(msg.id);
      if (resolver) {
        pedidosPendentesAgente.delete(msg.id);
        resolver(msg.result);
      }
      return;
    }

    if (msg.id === undefined) {
      registrar({ tipo: "aviso", method: msg.method, params: msg.params });
      if (msg.method === "session/cancel" && cancelarPromessa?.disparar) {
        cancelarPromessa.disparar();
      }
      return;
    }

    atenderPedido(msg).then(
      (result) => enviar({ id: msg.id, result }),
      (erro) =>
        enviar({
          id: msg.id,
          error: {
            code: typeof erro.code === "number" ? erro.code : -32603,
            message: erro.message || "Erro interno",
            ...(erro.data !== undefined ? { data: erro.data } : {}),
          },
        }),
    );
  });
}
