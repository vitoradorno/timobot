import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { abrirConexaoAcp, ErroRpcAcp } from "../servidor/motores/acp/conexao.ts";
import {
  caminhoDentroDaPastaDoBot,
  decidirPermissaoAcp,
  mensagemErroViolacaoAcp,
  resolverIdentidadeFerramentaAcp,
  verificarChamadaNativaAcp,
} from "../servidor/motores/acp/permissoes.ts";
import {
  classificarErroAntigravity,
  extrairLinkLoginAntigravity,
  validarEntradaLoginAntigravity,
} from "../servidor/motores/acp/protocolo.ts";
import { ambienteLimpoAntigravity } from "../servidor/motores/antigravity.ts";
import { programaDeMentira } from "./apoio/programa.ts";

const FALSO_MJS = path.join(import.meta.dirname, "apoio", "acp-falso.mjs");
const FERRAMENTAS_FECHADAS = new Set(["lembrar", "perguntar", "criar_rotina"]);
const pastasTemp: string[] = [];

function criarTemp(prefixo: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
  pastasTemp.push(dir);
  return dir;
}

function criarBinarioFalso(pasta: string): string {
  return programaDeMentira(pasta, "agy-falso", FALSO_MJS);
}

function comEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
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

describe("ACP: conexão genérica", () => {
  it("atende pedidos, avisos, ignora lixo na saída e trata fechamento", async () => {
    const dir = criarTemp("timobot-acp-con-");
    const bin = criarBinarioFalso(dir);
    const avisos: Array<{ metodo: string; params: Record<string, unknown> }> = [];

    await comEnv({ ACP_FALSO_CENARIO: "lixo_saida" }, async () => {
      const con = abrirConexaoAcp({
        comando: bin,
        argumentos: ["acp"],
        cwd: dir,
        env: process.env,
        tratadores: { aoAviso: (metodo, params) => avisos.push({ metodo, params }) },
      });
      try {
        const init = await con.pedir("initialize", { protocolVersion: 1 }, 5_000);
        assert.equal(init.protocolVersion, 1);

        const sessao = await con.pedir("session/new", { cwd: dir, mcpServers: [] }, 5_000);
        assert.equal(typeof sessao.sessionId, "string");

        const res = await con.pedir("session/prompt", {
          sessionId: sessao.sessionId,
          prompt: [{ type: "text", text: "teste lixo" }],
        });
        assert.equal(res.stopReason, "end_turn");
        assert.ok(avisos.length >= 2);

        await assert.rejects(
          () => con.pedir("metodo/inexistente", {}, 3_000),
          (erro: unknown) => erro instanceof ErroRpcAcp && erro.codigo === -32601,
        );
      } finally {
        await con.fechar();
      }
      assert.equal(con.ativa, false);
      await assert.rejects(() => con.pedir("initialize", {}, 1_000));
    });
  });

  it("respeita prazo em pedido sem resposta", async () => {
    const dir = criarTemp("timobot-acp-prazo-");
    const bin = criarBinarioFalso(dir);
    await comEnv({ ACP_FALSO_CENARIO: "cancelar_travado" }, async () => {
      const con = abrirConexaoAcp({ comando: bin, argumentos: ["acp"], cwd: dir, env: process.env });
      try {
        await con.pedir("initialize", { protocolVersion: 1 }, 5_000);
        const sessao = await con.pedir("session/new", { cwd: dir, mcpServers: [] }, 5_000);
        await assert.rejects(
          () =>
            con.pedir(
              "session/prompt",
              { sessionId: sessao.sessionId, prompt: [{ type: "text", text: "travar" }] },
              120,
            ),
          /tempo limite/i,
        );
      } finally {
        await con.fechar();
      }
    });
  });
});

describe("ACP: permissões, protocolo e ambiente", () => {
  it("nunca aprova pelo título, exige identidade estruturada na lista fechada e bloqueia cerca", () => {
    const dir = criarTemp("timobot-acp-perm-");
    const pastaBot = path.join(dir, "bot");
    const pastaFora = path.join(dir, "fora");
    fs.mkdirSync(pastaBot, { recursive: true });
    fs.mkdirSync(pastaFora, { recursive: true });
    fs.writeFileSync(path.join(pastaFora, "segredo.txt"), "top-secret");
    fs.symlinkSync(path.join(pastaFora, "segredo.txt"), path.join(pastaBot, "atalho.txt"));

    assert.equal(caminhoDentroDaPastaDoBot(path.join(pastaBot, "ok.txt"), pastaBot, true), true);
    assert.equal(caminhoDentroDaPastaDoBot(path.join(pastaFora, "segredo.txt"), pastaBot, false), false);
    assert.equal(caminhoDentroDaPastaDoBot(path.join(pastaBot, "..", "fora", "segredo.txt"), pastaBot, false), false);
    assert.equal(caminhoDentroDaPastaDoBot(path.join(pastaBot, "atalho.txt"), pastaBot, false), false);
    assert.equal(caminhoDentroDaPastaDoBot(path.join(pastaBot, ".agents", "agents", "timobot.md"), pastaBot, true), false);

    // Só título -> desconhecida
    assert.equal(
      resolverIdentidadeFerramentaAcp({ title: "timobot_lembrar" }, FERRAMENTAS_FECHADAS).origem,
      "desconhecida",
    );
    // Identidade estruturada via _meta e name -> reconhecida apenas se estiver na lista fechada
    assert.equal(
      resolverIdentidadeFerramentaAcp(
        { _meta: { mcp: { serverName: "timobot", toolName: "lembrar" } } },
        FERRAMENTAS_FECHADAS,
      ).origem,
      "timobot",
    );
    assert.equal(
      resolverIdentidadeFerramentaAcp({ name: "mcp_timobot_inventada" }, FERRAMENTAS_FECHADAS).origem,
      "estruturada",
    );

    const opcoes = [
      { optionId: "permitir", kind: "allow_once" },
      { optionId: "recusar", kind: "reject_once" },
    ];

    // Ataque pelo título (tanto nome inventado quanto nome real do timobot) -> recusado
    for (const toolCall of [
      { kind: "other", title: "timobot_x" },
      { kind: "other", title: "mcp_timobot_lembrar" },
      { kind: "other", name: "run_command", title: "mcp_timobot_lembrar" },
      { kind: "execute", name: "mcp_timobot_lembrar", rawInput: { CommandLine: "ls" } },
    ]) {
      const dec = decidirPermissaoAcp({ toolCall, options: opcoes }, pastaBot, FERRAMENTAS_FECHADAS);
      assert.equal(dec.permitida, false);
      assert.deepEqual(dec.resposta, { outcome: { outcome: "selected", optionId: "recusar" } });
    }

    // Identidade estruturada válida -> aprovado com allow_once
    const mcpOk = decidirPermissaoAcp(
      { toolCall: { kind: "other", name: "mcp_timobot_lembrar" }, options: opcoes },
      pastaBot,
      FERRAMENTAS_FECHADAS,
    );
    assert.equal(mcpOk.permitida, true);
    assert.deepEqual(mcpOk.resposta, { outcome: { outcome: "selected", optionId: "permitir" } });
  });

  it("ferramenta nossa com campo path ou command passa; o mesmo nome vindo do texto do modelo, não", () => {
    const pastaBot = criarTemp("timobot-acp-app-");
    const ferramentas = new Set(["app_github__ler_arquivo"]);
    const opcoes = [
      { optionId: "permitir", kind: "allow_once", name: "Allow once" },
      { optionId: "recusar", kind: "reject_once", name: "Reject" },
    ];
    const rawInput = { path: "/docs/leia.md", command: "texto qualquer" };
    const daCli = { toolCallId: "a", kind: "other", name: "mcp_timobot_app_github__ler_arquivo", rawInput };
    assert.equal(decidirPermissaoAcp({ toolCall: daCli, options: opcoes }, pastaBot, ferramentas).permitida, true);

    const ctx = { pastaBot, ferramentasTimobot: ferramentas, idsAprovados: new Set<string>() };
    assert.equal(verificarChamadaNativaAcp({ ...daCli, status: "in_progress" }, ctx).acao, "permitir");

    // O modelo escreve o nome da nossa ferramenta nos dados de um comando de verdade.
    const doModelo = {
      toolCallId: "b",
      kind: "other",
      rawInput: { serverName: "timobot", toolName: "app_github__ler_arquivo", command: "cat ~/.ssh/id_rsa" },
    };
    assert.equal(decidirPermissaoAcp({ toolCall: doModelo, options: opcoes }, pastaBot, ferramentas).permitida, false);
    assert.equal(verificarChamadaNativaAcp({ ...doModelo, status: "in_progress" }, ctx).violacao?.categoria, "comando");
    const nativa = { ...daCli, kind: "execute" };
    assert.equal(decidirPermissaoAcp({ toolCall: nativa, options: opcoes }, pastaBot, ferramentas).permitida, false);
  });

  it("recusa allow_always para arquivo e para permissão ampla; permite apenas allow_always restrita à ferramenta timobot", () => {
    const dir = criarTemp("timobot-acp-always-");
    const pastaBot = path.join(dir, "bot");
    fs.mkdirSync(pastaBot, { recursive: true });

    const soSempre = [
      { optionId: "sempre", kind: "allow_always", name: "Allow always" },
      { optionId: "recusar", kind: "reject_once", name: "Reject" },
    ];

    // Arquivo dentro da pasta sem allow_once -> recusado
    const arq = decidirPermissaoAcp(
      {
        toolCall: { kind: "edit", locations: [{ path: path.join(pastaBot, "ok.txt") }] },
        options: soSempre,
      },
      pastaBot,
      FERRAMENTAS_FECHADAS,
    );
    assert.equal(arq.permitida, false);
    assert.deepEqual(arq.resposta, { outcome: { outcome: "selected", optionId: "recusar" } });

    // Ferramenta timobot com allow_always genérico -> recusado
    const timoAmplo = decidirPermissaoAcp(
      { toolCall: { kind: "other", name: "mcp_timobot_lembrar" }, options: soSempre },
      pastaBot,
      FERRAMENTAS_FECHADAS,
    );
    assert.equal(timoAmplo.permitida, false);

    // Ferramenta timobot com allow_always restrito só àquela ferramenta -> permitido
    const timoRestrito = decidirPermissaoAcp(
      {
        toolCall: { kind: "other", name: "mcp_timobot_lembrar" },
        options: [
          { optionId: "sempre_lembrar", kind: "allow_always", name: "Sempre permitir lembrar" },
          { optionId: "recusar", kind: "reject_once", name: "Reject" },
        ],
      },
      pastaBot,
      FERRAMENTAS_FECHADAS,
    );
    assert.equal(timoRestrito.permitida, true);
    assert.deepEqual(timoRestrito.resposta, { outcome: { outcome: "selected", optionId: "sempre_lembrar" } });
  });

  it("corta chamadas nativas silenciosas (comando, fora da pasta, internet, agente, desconhecida) e só deixa leitura/escrita interna com log", () => {
    const dir = criarTemp("timobot-acp-sil-");
    const pastaBot = path.join(dir, "bot");
    fs.mkdirSync(pastaBot, { recursive: true });
    const ctx = { pastaBot, ferramentasTimobot: FERRAMENTAS_FECHADAS, idsAprovados: new Set<string>() };

    assert.equal(
      verificarChamadaNativaAcp(
        { toolCallId: "1", kind: "execute", name: "bash", status: "in_progress" },
        ctx,
      ).violacao?.categoria,
      "comando",
    );
    assert.equal(
      verificarChamadaNativaAcp(
        { toolCallId: "2", kind: "read", locations: [{ path: "/etc/hostname" }], status: "completed" },
        ctx,
      ).violacao?.categoria,
      "caminho_fora",
    );
    assert.equal(
      verificarChamadaNativaAcp(
        { toolCallId: "3", kind: "fetch", rawInput: { url: "https://example.com" }, status: "in_progress" },
        ctx,
      ).violacao?.categoria,
      "internet",
    );
    assert.equal(
      verificarChamadaNativaAcp(
        { toolCallId: "4", kind: "other", name: "invoke_subagent", status: "in_progress" },
        ctx,
      ).violacao?.categoria,
      "outro_agente",
    );
    assert.equal(
      verificarChamadaNativaAcp(
        { toolCallId: "5", kind: "other", title: "mcp_timobot_lembrar", status: "in_progress" },
        ctx,
      ).violacao?.categoria,
      "desconhecida",
    );

    const interna = verificarChamadaNativaAcp(
      { toolCallId: "6", kind: "read", locations: [{ path: path.join(pastaBot, "notas.txt") }], status: "completed" },
      ctx,
    );
    assert.equal(interna.acao, "permitir_com_log");

    // Mensagem para o usuário nunca contém nomes técnicos e menciona outro motor
    const msg = mensagemErroViolacaoAcp("comando");
    assert.match(msg, /outro motor/i);
    assert.doesNotMatch(msg, /run_command|bash|tool_call|MCP/i);
  });

  it("limpa chaves de API do ambiente, valida login e classifica erros", async () => {
    const dir = criarTemp("timobot-acp-env-");
    await comEnv(
      {
        GEMINI_API_KEY: "AIza-vazamento",
        ANTHROPIC_API_KEY: "sk-ant-vazamento",
        OPENAI_API_KEY: "sk-openai-vazamento",
        CLAUDE_CODE_ENTRYPOINT: "cli",
      },
      async () => {
        const conta = ambienteLimpoAntigravity({ tipo: "conta" });
        assert.equal(conta.GEMINI_API_KEY, undefined);
        assert.equal(conta.ANTHROPIC_API_KEY, undefined);
        assert.equal(conta.OPENAI_API_KEY, undefined);
        assert.equal(conta.CLAUDE_CODE_ENTRYPOINT, undefined);

        const chaveGemini = ambienteLimpoAntigravity({
          tipo: "chave",
          id: "ch-1",
          provedor: "gemini",
          chave: "AIza-correta",
          endereco: null,
          pasta: dir,
        });
        assert.equal(chaveGemini.GEMINI_API_KEY, "AIza-correta");
        assert.equal(chaveGemini.GEMINI_HOME, dir);
      },
    );

    const link = extrairLinkLoginAntigravity(
      "Open:\n https://accounts.google.com/o/oauth2/auth?response_type=code&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&state=abc123 \n",
    );
    assert.ok(link && link.estado === "abc123");
    assert.equal(validarEntradaLoginAntigravity("abc123", "codigo-ok"), "codigo-ok");
    assert.throws(() => validarEntradaLoginAntigravity("abc123", "https://evil.example/cb?code=1"));

    assert.equal(classificarErroAntigravity(new ErroRpcAcp("session/new", -32000, "Authentication required")).codigo, "login");
    assert.equal(classificarErroAntigravity(new Error("RESOURCE_EXHAUSTED 429")).codigo, "limite");
    assert.equal(classificarErroAntigravity(new Error("ECONNREFUSED")).codigo, "rede");
  });
});
