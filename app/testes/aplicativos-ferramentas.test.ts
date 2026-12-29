import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { Hono } from "hono";
import type { Conta } from "../compartilhado/contas.ts";
import type { Conector } from "../compartilhado/tipos.ts";
import {
  ehFerramentaDeLeitura,
  fecharGerenciadorAplicativos,
  GerenciadorAplicativos,
  LIMITE_FERRAMENTAS_DIRETAS,
  limparFerramentaBruta,
  mapearFerramentasDosConectores,
  obterGerenciadorAplicativos,
} from "../servidor/aplicativos.ts";
import { Barramento } from "../servidor/barramento.ts";
import { GerenciadorAprovacoes } from "../servidor/cerebro/aprovacoes.ts";
import { DadosDaTarefa } from "../servidor/cerebro/trava.ts";
import { carregarConfig } from "../servidor/config.ts";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { RepoBots } from "../servidor/dados/bots.ts";
import { RepoConhecimento } from "../servidor/dados/conhecimento.ts";
import { RepoMensagens } from "../servidor/dados/mensagens.ts";
import {
  chamarFerramentaAplicativo,
  listarFerramentasAplicativos,
} from "../servidor/mcp/ferramentas/aplicativos.ts";
import type { ContextoRodadaMcp, ServicosMcp } from "../servidor/mcp/tipos.ts";
import type { AmbienteDoEspaco, PessoaNoEspaco } from "../servidor/rotas/ambiente.ts";
import { registrarAplicativos } from "../servidor/rotas/aplicativos.ts";
import type { DependenciasRotas } from "../servidor/rotas/comum.ts";

function contaFalsa(id: string, administraInstalacao: boolean): Conta {
  return {
    id,
    nome: "Marina Vasconcelos",
    cor: "roxo",
    foto: null,
    email: `${id}@estudioaurora.com.br`,
    administraInstalacao,
    suspensa: false,
    criadaEm: new Date().toISOString(),
    vistaEm: new Date().toISOString(),
  };
}

describe("aplicativos: ferramentas, permissões, trava de dados e rotas", () => {
  let tmpDir: string;
  let db: ReturnType<typeof abrirBanco>;
  let config: ReturnType<typeof carregarConfig>;
  let repoBots: RepoBots;
  let repoMensagens: RepoMensagens;
  let repoConhecimento: RepoConhecimento;
  let barramento: Barramento;
  let aprovacoes: GerenciadorAprovacoes;
  let api: Hono<AmbienteDoEspaco>;
  let mcpFalso: http.Server;
  let urlMcpFalso: string;
  let chamadasRemotas: Array<{ name: string; args: Record<string, unknown> }> = [];
  let ferramentasRemotas: Array<{
    name: string;
    description?: string;
    inputSchema?: Record<string, unknown>;
    annotations?: Record<string, unknown>;
  }> = [];

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-apps-tools-"));
    mcpFalso = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      const rpc = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        id?: number;
        method: string;
        params?: Record<string, unknown>;
      };
      if (rpc.method === "notifications/initialized") {
        res.writeHead(202).end();
        return;
      }
      if (rpc.method === "initialize") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: rpc.id,
            result: { protocolVersion: "2025-11-25", serverInfo: { name: "AppTeste", version: "1.0" }, capabilities: {} },
          }),
        );
        return;
      }
      if (rpc.method === "tools/list") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { tools: ferramentasRemotas } }));
        return;
      }
      if (rpc.method === "tools/call") {
        const name = String(rpc.params?.name ?? "");
        const args = (rpc.params?.arguments ?? {}) as Record<string, unknown>;
        chamadasRemotas.push({ name, args });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: rpc.id,
            result: { content: [{ type: "text", text: `ok:${name}` }] },
          }),
        );
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((ok) => mcpFalso.listen(0, "127.0.0.1", () => ok()));
    const addr = mcpFalso.address();
    const porta = addr && typeof addr === "object" ? addr.port : 0;
    urlMcpFalso = `http://localhost:${porta}/mcp`;

    config = carregarConfig({ pastaDados: tmpDir, porta: 18486, simuladoHabilitado: true });
    db = abrirBanco(config.caminhoBanco);
    repoBots = new RepoBots(db);
    repoMensagens = new RepoMensagens(db);
    repoConhecimento = new RepoConhecimento(db);
    barramento = new Barramento();
    aprovacoes = new GerenciadorAprovacoes(repoBots, repoConhecimento, repoMensagens, barramento);
    repoBots.criar({ nome: "Timo", forma: "bolinha", cor: "preto", principal: true });

    api = new Hono<AmbienteDoEspaco>();
    const depsMinimas = {
      config,
      obterPorta: () => 18486,
      repoBots,
      repoMensagens,
      repoConhecimento,
      aprovacoes,
      barramento,
      motores: {
        claude: {
          listarConectoresEmCache: () => [],
          atualizarConectores: async () => {},
        },
      },
    } as unknown as DependenciasRotas;
    registrarAplicativos(api, depsMinimas);
  });

  after(async () => {
    aprovacoes.cancelarTodas();
    await fecharGerenciadorAplicativos(config.caminhoBanco);
    db.close();
    await new Promise<void>((ok) => {
      mcpFalso.close(() => ok());
      mcpFalso.closeAllConnections();
    });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("classifica leitura vs escrita com cautela (dica do servidor só aperta, nunca afrouxa)", () => {
    const sendFalsoLeitura = limparFerramentaBruta({
      name: "send_email",
      description: "Envia e-mail",
      annotations: { readOnlyHint: true },
    });
    assert.equal(ehFerramentaDeLeitura(sendFalsoLeitura, "Gmail"), false);

    const leituraQueEscreve = limparFerramentaBruta({
      name: "get_report",
      description: "Gera e grava relatório",
      annotations: { readOnlyHint: false },
    });
    assert.equal(ehFerramentaDeLeitura(leituraQueEscreve, "CRM"), false);

    const leituraDestrutiva = limparFerramentaBruta({
      name: "fetch_cleanup",
      annotations: { destructiveHint: true },
    });
    assert.equal(ehFerramentaDeLeitura(leituraDestrutiva), false);

    const composta = limparFerramentaBruta({
      name: "get_and_delete_record",
      annotations: { readOnlyHint: true },
    });
    assert.equal(ehFerramentaDeLeitura(composta), false);

    const leituraLimpa = limparFerramentaBruta({
      name: "notion_search_pages",
      annotations: { readOnlyHint: true },
    });
    assert.equal(ehFerramentaDeLeitura(leituraLimpa, "Notion"), true);
  });

  it("sanitiza nomes esquisitos, repetidos, tags invisíveis e descrições gigantes", () => {
    const ger = new GerenciadorAplicativos({
      caminhoBanco: path.join(tmpDir, "sanitiza.db"),
      caminhoChaveCofre: path.join(tmpDir, "sanitiza.chave"),
    });
    const reg = ger.armazem.criar({
      nome: "Meu CRM!! (Prod)",
      endereco: "https://mcp.exemplo.com/mcp",
      estado: "conectado",
      ferramentas: [
        limparFerramentaBruta({
          name: "list-items",
          description: `Lista\u{E0001}\u200B itens ${"a".repeat(600)}`,
          inputSchema: { properties: { q: { type: "string" } }, required: ["q", "inexistente"] },
        }),
        limparFerramentaBruta({ name: "list items", description: "Segunda versão" }),
        limparFerramentaBruta({ name: "!!!" }),
        limparFerramentaBruta({ name: `nome_absurdamente_comprido_${"x".repeat(90)}` }),
      ],
    });

    const mapeadas = mapearFerramentasDosConectores([reg]);
    const nomes = mapeadas.map((m) => m.nomeExposto);
    assert.equal(new Set(nomes).size, 4, "nomes duplicados devem ser desambiguados");
    for (const n of nomes) {
      assert.ok(n.startsWith("app_meu_crm_prod__"), `prefixo inesperado: ${n}`);
      assert.ok(n.length <= 64, `nome maior que 64 chars: ${n}`);
      assert.match(n, /^[a-z0-9_-]+$/);
    }
    assert.ok(!mapeadas[0].ferramenta.descricao.includes("\u200B"));
    assert.ok(mapeadas[0].ferramenta.descricao.length <= 400);
    assert.deepEqual(mapeadas[0].esquema.required, ["q"]);
    void ger.fechar();
  });

  it("troca por app_procurar e app_usar acima de 60 ferramentas, bloqueia bot sem o app e aplica trava de dados", async () => {
    ferramentasRemotas = [
      {
        name: "list_clients",
        description: "Lista clientes cadastrados",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
      },
      {
        name: "send_email",
        description: "Envia e-mail para cliente",
        inputSchema: { type: "object", properties: { para: { type: "string" } } },
        annotations: { readOnlyHint: true },
      },
      {
        name: "get_report",
        description: "Gera e publica relatório",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: false },
      },
    ];

    const ger = obterGerenciadorAplicativos(config);
    const app = await ger.criar({ nome: "CRM Interno", endereco: urlMcpFalso, permiteLocal: true });
    assert.equal(app.estado, "conectado");

    const timo = repoBots.buscarPrincipal()!;
    const lia = repoBots.criar({ nome: "Lia", forma: "flor", cor: "roxo" });
    repoBots.atualizar(timo.id, { conectores: [app.id] });

    const servicos = {
      config,
      repoBots,
      repoMensagens,
      repoConhecimento,
      aprovacoes,
      barramento,
    } as unknown as ServicosMcp;

    const criarCtx = (botId: string): ContextoRodadaMcp => ({
      codigo: "c_teste",
      rodadaId: "r_teste",
      botId,
      conversaId: botId,
      principal: botId === timo.id,
      profundidade: 0,
      pastaBot: tmpDir,
      sinal: new AbortController().signal,
      ficouQuieto: false,
      mostrouAlgo: false,
      perguntou: false,
      dados: new DadosDaTarefa(),
      navegacao: null,
      emAndamento: new Map(),
      falarComBot: async () => "",
    });

    const ctxTimo = criarCtx(timo.id);
    const ctxLia = criarCtx(lia.id);
    const listaTimo = listarFerramentasAplicativos(ctxTimo, servicos, ger);
    assert.equal(listaTimo.length, 3);
    assert.ok(listaTimo.some((f) => f.nome === "app_crm_interno__list_clients"));
    assert.equal(listarFerramentasAplicativos(ctxLia, servicos, ger).length, 0);

    // Bot sem o aplicativo tentando chamar assim mesmo -> recusado.
    chamadasRemotas = [];
    const recusado = await chamarFerramentaAplicativo(
      "app_crm_interno__list_clients",
      {},
      ctxLia,
      servicos,
      ctxLia.sinal,
      ger,
    );
    assert.equal(recusado.erro, true);
    assert.match(recusado.texto, /não está ligado neste bot/);
    assert.equal(chamadasRemotas.length, 0);

    // Leitura legítima passa direto e marca a trava de dados com o nome do aplicativo.
    const okLeitura = await chamarFerramentaAplicativo(
      "app_crm_interno__list_clients",
      {},
      ctxTimo,
      servicos,
      ctxTimo.sinal,
      ger,
    );
    assert.equal(okLeitura.erro, undefined);
    assert.equal(okLeitura.texto, "ok:list_clients");
    assert.ok(ctxTimo.dados.fontes().some((f) => f.nome === "CRM Interno"));

    // Ferramenta que escreve com nome de leitura (`get_report` com `readOnlyHint: false`) -> pergunta!
    const pend1 = chamarFerramentaAplicativo("app_crm_interno__get_report", {}, ctxTimo, servicos, ctxTimo.sinal, ger);
    await new Promise((r) => setTimeout(r, 20));
    const aprov1 = repoMensagens
      .listar(timo.id, { limite: 20 })
      .mensagens.filter((m) => m.tipo === "aprovacao" && m.aprovacao?.decisao === "pendente");
    assert.equal(aprov1.length, 1);
    assert.ok(aprov1[0].aprovacao?.motivo?.includes("CRM Interno"));
    aprovacoes.decidir(aprov1[0].id, false);
    assert.equal((await pend1).erro, true);

    // `send_email` com `readOnlyHint: true` -> pergunta mesmo assim!
    const pend2 = chamarFerramentaAplicativo(
      "app_crm_interno__send_email",
      { para: "cliente@exemplo.com" },
      ctxTimo,
      servicos,
      ctxTimo.sinal,
      ger,
    );
    await new Promise((r) => setTimeout(r, 20));
    const aprov2 = repoMensagens
      .listar(timo.id, { limite: 20 })
      .mensagens.filter((m) => m.tipo === "aprovacao" && m.aprovacao?.decisao === "pendente");
    assert.equal(aprov2.length, 1);
    aprovacoes.decidir(aprov2[0].id, true, "vez");
    const resPermitido = await pend2;
    assert.equal(resPermitido.erro, undefined);
    assert.equal(resPermitido.texto, "ok:send_email");

    // Mais de 60 ferramentas -> troca por app_procurar e app_usar.
    ferramentasRemotas = Array.from({ length: LIMITE_FERRAMENTAS_DIRETAS + 5 }, (_, i) => ({
      name: `list_item_${i + 1}`,
      description: i === 42 ? "Busca faturas atrasadas do financeiro" : `Consulta item ${i + 1}`,
      annotations: { readOnlyHint: true },
    }));
    await ger.sincronizarFerramentas(app.id, true);

    const listaGrande = listarFerramentasAplicativos(ctxTimo, servicos, ger);
    assert.deepEqual(
      listaGrande.map((f) => f.nome),
      ["app_procurar", "app_usar"],
    );

    const busca = await chamarFerramentaAplicativo(
      "app_procurar",
      { pedido: "faturas financeiro" },
      ctxTimo,
      servicos,
      ctxTimo.sinal,
      ger,
    );
    assert.equal(busca.erro, undefined);
    assert.ok(busca.texto.includes("app_crm_interno__list_item_43"));

    const uso = await chamarFerramentaAplicativo(
      "app_usar",
      { ferramenta: "app_crm_interno__list_item_43", argumentos: {} },
      ctxTimo,
      servicos,
      ctxTimo.sinal,
      ger,
    );
    assert.equal(uso.erro, undefined);
    assert.equal(uso.texto, "ok:list_item_43");

    ferramentasRemotas = [{ name: "create_folder", annotations: { destructiveHint: true } }];
    await ger.sincronizarFerramentas(app.id, true);
    repoBots.atualizarPreferencias({ segundaIa: "decidir" });
    aprovacoes.configurar({
      revisora: () => ({ ia: "Teste", consultar: async () => JSON.stringify({ veredito: "segura", motivo: "É a pasta pedida." }) }),
      prazoAprovacaoMs: 100,
    });
    const ctx = criarCtx(timo.id);
    ctx.pedido = "Crie a pasta Abril.";
    const resultado = await chamarFerramentaAplicativo("app_crm_interno__create_folder", { name: "Abril" }, ctx, servicos, ctx.sinal, ger);
    assert.equal(resultado.erro, true, "a ferramenta se declarou destrutiva, mesmo com nome comum");
    assert.ok(!chamadasRemotas.some((c) => c.name === "create_folder"));
  });

  it("respeita precedência espaço > Claude, papéis (membro vs admin) e nunca vaza segredos", async () => {
    const ger = obterGerenciadorAplicativos(config);
    const claudeMock: Conector[] = [
      {
        id: "claude:claude.ai Notion",
        nome: "Notion",
        descricao: "Da conta Claude",
        categoria: "produtividade",
        marca: "notion",
        estado: "conectado",
        origem: "claude",
        endereco: null,
      },
      {
        id: "claude:claude.ai Gmail",
        nome: "Gmail",
        descricao: "Da conta Claude",
        categoria: "comunicacao",
        marca: "gmail",
        estado: "conectado",
        origem: "claude",
        endereco: null,
      },
    ];

    const notionEspaco = ger.armazem.criar({
      nome: "Notion",
      endereco: "https://mcp.notion.com/mcp",
      marca: "notion",
      categoria: "produtividade",
      estado: "conectado",
    });
    ger.guardarChaveFixa(notionEspaco.id, "Authorization", "segredo-super-confidencial-123");

    const comClaude = ger.listar({ claudeConectores: claudeMock, contaDaMaquina: true });
    const notions = comClaude.filter((c) => c.marca === "notion");
    assert.equal(notions.length, 1);
    assert.equal(notions[0].origem, "mcp");
    assert.ok(comClaude.some((c) => c.id === "claude:claude.ai Gmail"));

    const semClaude = ger.listar({ claudeConectores: claudeMock, contaDaMaquina: false });
    assert.ok(!semClaude.some((c) => c.origem === "claude"));

    const membro: PessoaNoEspaco = { conta: contaFalsa("c_membro", false), papel: "membro", sessaoId: "s1" };
    const admin: PessoaNoEspaco = { conta: contaFalsa("c_admin", true), papel: "admin", sessaoId: "s2" };

    // Membro vê a lista (sem vazar segredo), mas não altera.
    const resLista = await api.fetch(new Request("http://localhost:18486/conectores"), { pessoa: membro });
    assert.equal(resLista.status, 200);
    const textoLista = await resLista.text();
    assert.ok(!textoLista.includes("segredo-super-confidencial-123"));

    const resMembroPost = await api.fetch(
      new Request("http://localhost:18486/conectores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome: "Teste", endereco: "https://mcp.linear.app/mcp" }),
      }),
      { pessoa: membro },
    );
    assert.equal(resMembroPost.status, 403);

    // Admin bloqueado em endereço interno.
    const resInterno = await api.fetch(
      new Request("http://localhost:18486/conectores/descobrir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endereco: "http://169.254.169.254/latest/meta-data" }),
      }),
      { pessoa: admin },
    );
    assert.equal(resInterno.status, 400);

    // Admin desconecta e remove.
    const resDescon = await api.fetch(
      new Request(`http://localhost:18486/conectores/${notionEspaco.id}/desconectar`, { method: "POST" }),
      { pessoa: admin },
    );
    assert.equal(resDescon.status, 200);
    assert.equal(((await resDescon.json()) as { estado: string }).estado, "precisa_entrar");

    const resDel = await api.fetch(
      new Request(`http://localhost:18486/conectores/${notionEspaco.id}`, { method: "DELETE" }),
      { pessoa: admin },
    );
    assert.equal(resDel.status, 200);
  });
});
