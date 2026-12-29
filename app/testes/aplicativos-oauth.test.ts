import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import {
  ClienteMcpHttp,
  descobrirOAuth,
  GerenciadorAplicativos,
  paginaRetorno,
  Rede,
  SemAcesso,
} from "../servidor/aplicativos.ts";
import { criarServidorMcpOAuthFalso } from "./apoio/mcp-falso.ts";

describe("aplicativos: OAuth 2.1, cliente MCP e segurança de rede", () => {
  let tmpDir: string;
  let fake: ReturnType<typeof criarServidorMcpOAuthFalso>;
  let origemFake: string;
  let gerenciador: GerenciadorAplicativos;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-apps-oauth-"));
    fake = criarServidorMcpOAuthFalso();
    origemFake = await fake.iniciar();
    gerenciador = new GerenciadorAplicativos({
      caminhoBanco: path.join(tmpDir, "timobot.db"),
      caminhoChaveCofre: path.join(tmpDir, "cofre.chave"),
      permiteLocal: true,
      tempoLimiteMs: 5_000,
      limiteBytes: 16_384,
    });
  });

  after(async () => {
    await gerenciador.fechar();
    await fake.fechar();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("faz fluxo OAuth 2.1 completo: descoberta, DCR, PKCE S256, resource, state e sincroniza ferramentas", async () => {
    const criado = await gerenciador.criar({
      nome: "Aurora Docs",
      endereco: `${origemFake}/mcp`,
      permiteLocal: true,
    });
    assert.equal(criado.estado, "precisa_entrar");

    const inicio = await gerenciador.iniciarEntrada({
      conectorId: criado.id,
      redirectUri: "http://localhost:18486/api/conectores/retorno",
      espacoId: "e_espaco1",
      pessoaId: "c_marina",
      permiteLocal: true,
    });
    assert.equal(inicio.conectado, false);

    // Confere parâmetros PKCE S256 e resource (RFC 8707) na URL de autorização.
    const authUrl = new URL(inicio.endereco);
    assert.equal(authUrl.searchParams.get("code_challenge_method"), "S256");
    assert.ok(authUrl.searchParams.get("code_challenge"));
    assert.equal(authUrl.searchParams.get("resource"), `${origemFake}/mcp`);
    const state = authUrl.searchParams.get("state")!;
    assert.ok(state.length >= 20);

    // Simula aprovação no servidor de autorização.
    const authRes = await fetch(inicio.endereco);
    assert.equal(authRes.status, 200);
    const { code } = (await authRes.json()) as { code: string };
    assert.equal(fake.estado.ultimoResourceAuth, `${origemFake}/mcp`);

    // state trocado falha.
    const trocado = await gerenciador.concluirRetorno({
      code,
      state: "state-errado",
      error: null,
      espacoId: "e_espaco1",
      pessoaId: "c_marina",
      permiteLocal: true,
    });
    assert.equal(trocado.ok, false);

    // Conclusão correta com PKCE + resource.
    const ok = await gerenciador.concluirRetorno({
      code,
      state,
      error: null,
      espacoId: "e_espaco1",
      pessoaId: "c_marina",
      permiteLocal: true,
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.conta, "marina@estudioaurora.com.br");
    assert.equal(fake.estado.ultimoResourceToken, `${origemFake}/mcp`);

    // state reusado é recusado (uso único).
    const reusado = await gerenciador.concluirRetorno({
      code,
      state,
      error: null,
      espacoId: "e_espaco1",
      pessoaId: "c_marina",
      permiteLocal: true,
    });
    assert.equal(reusado.ok, false);

    const detalhado = gerenciador.buscarDetalhado(criado.id)!;
    assert.equal(detalhado.estado, "conectado");
    assert.equal(detalhado.conta, "marina@estudioaurora.com.br");
    assert.equal(detalhado.ferramentas?.length, 2);
  });

  it("recusa state de outra pessoa ou outro espaço e rejeita código vencido", async () => {
    const criado = await gerenciador.criar({
      nome: "Outro App",
      endereco: `${origemFake}/mcp`,
      permiteLocal: true,
    });

    const inicio1 = await gerenciador.iniciarEntrada({
      conectorId: criado.id,
      redirectUri: "http://localhost:18486/api/conectores/retorno",
      espacoId: "e_espaco1",
      pessoaId: "c_marina",
      permiteLocal: true,
    });
    assert.equal(inicio1.conectado, false);
    const state1 = new URL(inicio1.endereco).searchParams.get("state")!;
    const { code: code1 } = (await (await fetch(inicio1.endereco)).json()) as { code: string };

    // Outra pessoa tentando concluir o state de Marina -> recusado.
    const outraPessoa = await gerenciador.concluirRetorno({
      code: code1,
      state: state1,
      error: null,
      espacoId: "e_espaco1",
      pessoaId: "c_intruso",
      permiteLocal: true,
    });
    assert.equal(outraPessoa.ok, false);

    // O mesmo link aberto por quem não entrou no Timobot, ou respondido por outro servidor, também não conecta.
    for (const quem of [{ pessoaId: null }, { pessoaId: "c_marina", iss: "https://outro-servico.example" }]) {
      const inicio = await gerenciador.iniciarEntrada({
        conectorId: criado.id,
        redirectUri: "http://localhost:18486/api/conectores/retorno",
        espacoId: "e_espaco1",
        pessoaId: "c_marina",
        permiteLocal: true,
      });
      assert.equal(inicio.conectado, false);
      const { code } = (await (await fetch(inicio.endereco)).json()) as { code: string };
      const volta = await gerenciador.concluirRetorno({
        code, state: new URL(inicio.endereco).searchParams.get("state"), error: null,
        espacoId: "e_espaco1", permiteLocal: true, ...quem,
      });
      assert.equal(volta.ok, false, JSON.stringify(quem));
    }

    // Código vencido -> recusado com estado precisa_entrar.
    fake.estado.codigoExpirado = true;
    const inicio2 = await gerenciador.iniciarEntrada({
      conectorId: criado.id,
      redirectUri: "http://localhost:18486/api/conectores/retorno",
      espacoId: "e_espaco1",
      pessoaId: "c_marina",
      permiteLocal: true,
    });
    assert.equal(inicio2.conectado, false);
    const state2 = new URL(inicio2.endereco).searchParams.get("state")!;
    const { code: code2 } = (await (await fetch(inicio2.endereco)).json()) as { code: string };
    const vencido = await gerenciador.concluirRetorno({
      code: code2,
      state: state2,
      error: null,
      espacoId: "e_espaco1",
      pessoaId: "c_marina",
      permiteLocal: true,
    });
    fake.estado.codigoExpirado = false;
    assert.equal(vencido.ok, false);
    assert.equal(gerenciador.buscarDetalhado(criado.id)?.estado, "precisa_entrar");
  });

  it("a página da volta não executa texto do outro servidor", () => {
    const { html, csp } = paginaRetorno({ ok: false, conectorId: "mcp_1", mensagem: `</script><script>alert(1)</script><img src=x onerror="alert(2)">` });
    assert.equal(html.match(/<script/g)?.length, 1);
    assert.doesNotMatch(html, /<img|alert\(1\)<\/script>/);
    const nonce = /<script nonce="([^"]+)">/.exec(html)?.[1];
    assert.ok(nonce && csp.includes(`script-src 'nonce-${nonce}'`));
    assert.doesNotMatch(html, /onclick/);
  });

  it("renova token sem corrida (2 chamadas juntas = 1 refresh), recupera 401 no meio e trata refresh recusado", async () => {
    const app = gerenciador.armazem.listar().find((c) => c.nome === "Aurora Docs")!;
    const acesso = gerenciador.armazem.lerAcesso(app.id)!;
    // Força expiração imediata para testar renovação concorrente.
    gerenciador.armazem.guardarAcesso(app.id, {
      conta: acesso.conta,
      segredo: acesso.segredo,
      expiraEm: new Date(Date.now() - 10_000).toISOString(),
    });

    fake.estado.renovacoes = 0;
    const [r1, r2] = await Promise.all([
      gerenciador.chamarFerramenta(app.id, "list_pages", {}),
      gerenciador.chamarFerramenta(app.id, "list_pages", {}),
    ]);
    assert.equal(r1.conteudo[0].text, "chamou:list_pages");
    assert.equal(r2.conteudo[0].text, "chamou:list_pages");
    assert.equal(fake.estado.renovacoes, 1, "duas chamadas simultâneas devem renovar o token uma única vez");

    // 401 no meio da conversa: renova e repete com sucesso.
    fake.estado.proximo401 = true;
    const r3 = await gerenciador.chamarFerramenta(app.id, "list_pages", {});
    assert.equal(r3.conteudo[0].text, "chamou:list_pages");
    assert.equal(fake.estado.renovacoes, 2);

    // Refresh recusado -> estado vira precisa_entrar.
    fake.estado.proximo401 = true;
    fake.estado.recusarRefresh = true;
    await assert.rejects(() => gerenciador.chamarFerramenta(app.id, "list_pages", {}), SemAcesso);
    assert.equal(gerenciador.buscarDetalhado(app.id)?.estado, "precisa_entrar");
    fake.estado.recusarRefresh = false;

    // Reconecta para os próximos testes.
    const novo = await gerenciador.iniciarEntrada({
      conectorId: app.id, redirectUri: "http://localhost:18486/api/conectores/retorno",
      espacoId: "e_espaco1", pessoaId: "c_marina", permiteLocal: true,
    });
    assert.equal(novo.conectado, false);
    const st = new URL(novo.endereco).searchParams.get("state")!;
    const { code } = (await (await fetch(novo.endereco)).json()) as { code: string };
    const fim = await gerenciador.concluirRetorno({
      code, state: st, error: null,
      espacoId: "e_espaco1", pessoaId: "c_marina", permiteLocal: true,
    });
    assert.equal(fim.ok, true);
  });

  it("recupera sessão perdida (404), lê SSE aos pedaços, recusa resposta gigante, suporta SSE legado e atualiza ferramenta que some", async () => {
    const app = gerenciador.armazem.listar().find((c) => c.nome === "Aurora Docs")!;

    // Sessão perdida (404) -> reinicializa uma vez e conclui.
    fake.estado.proximaSessao404 = true;
    const resSessao = await gerenciador.chamarFerramenta(app.id, "list_pages", {});
    assert.equal(resSessao.conteudo[0].text, "chamou:list_pages");

    // SSE aos pedaços (cortando UTF-8 e linhas) + progress + list_changed.
    fake.estado.responderEmSse = true;
    fake.estado.notificacoesListChanged = true;
    const progressos: number[] = [];
    let mudouLista = false;
    const clienteSse = new ClienteMcpHttp({
      endereco: `${origemFake}/mcp`,
      rede: new Rede(`${origemFake}/mcp`, true),
      cabecalhos: () => ({ Authorization: `Bearer ${fake.estado.tokenAtual}` }),
      aoAndamento: (info) => progressos.push(info.progresso),
      aoMudarFerramentas: () => {
        mudouLista = true;
      },
    });
    const resSse = await clienteSse.chamarFerramenta("list_pages", {});
    assert.equal(resSse.conteudo[0].text, "Olá com acentuação: café!");
    assert.deepEqual(progressos, [1]);
    assert.equal(mudouLista, true);
    await clienteSse.fechar();
    fake.estado.responderEmSse = false;
    fake.estado.notificacoesListChanged = false;

    // Resposta gigante (> limiteBytes = 16 KB) -> bloqueada.
    fake.estado.respostaGigante = true;
    await assert.rejects(() => gerenciador.chamarFerramenta(app.id, "list_pages", {}), /grande demais/);
    fake.estado.respostaGigante = false;

    // Ferramenta que sumiu no servidor -> rejeita com ErroFerramentaAusente.
    fake.estado.ferramentas = [fake.estado.ferramentas[0]];
    await assert.rejects(() => gerenciador.chamarFerramenta(app.id, "create_page", {}), /não existe mais/);

    // Reserva SSE legado (2024-11-05).
    fake.estado.apenasSseLegado = true;
    const clienteLegado = new ClienteMcpHttp({
      endereco: `${origemFake}/mcp`,
      rede: new Rede(`${origemFake}/mcp`, true),
      tempoLimiteMs: 5_000,
    });
    const infoLegado = await clienteLegado.inicializar();
    assert.equal(infoLegado.nome, "LegadoApp");
    const rLegado = await clienteLegado.chamarFerramenta("list_pages", {});
    assert.equal(rLegado.conteudo[0].text, "ok-legado");
    await clienteLegado.fechar();
    fake.estado.apenasSseLegado = false;
  });

  it("bloqueia endereço interno direto, por DNS privado, por descoberta OAuth e por redirecionamento", async () => {
    // Direto: http para fora, IP privado, metadados de nuvem, localhost sem permissão.
    for (const ruim of [
      "http://exemplo.com/mcp",
      "https://127.0.0.1/mcp",
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.5/mcp",
      "http://localhost:8466/mcp",
    ]) {
      const rede = new Rede(ruim, false);
      await assert.rejects(() => rede.abrir(ruim), /Endereço bloqueado/);
    }

    // DNS que resolve domínio público para IP privado (DNS rebinding / SSRF).
    const redeDnsPrivado = new Rede("https://mcp.publico.exemplo/mcp", {
      permiteLocal: false,
      resolverDns: async () => ["192.168.1.10"],
    });
    await assert.rejects(() => redeDnsPrivado.abrir("https://mcp.publico.exemplo/mcp"), /Endereço bloqueado/);

    // Descoberta OAuth apontando para endereço interno (metadados de nuvem ou outra porta local).
    fake.estado.descobertaMaliciosa = "http://169.254.169.254";
    const redeLocal = new Rede(`${origemFake}/mcp`, true);
    await assert.rejects(() => descobrirOAuth(`${origemFake}/mcp`, redeLocal), /Endereço bloqueado/);
    fake.estado.descobertaMaliciosa = "http://127.0.0.1:8466";
    await assert.rejects(() => descobrirOAuth(`${origemFake}/mcp`, redeLocal), /Endereço bloqueado/);
    fake.estado.descobertaMaliciosa = null;

    // Redirecionamento para endereço interno (mesmo partindo de localhost autorizado).
    fake.estado.redirecionarPara = "http://169.254.169.254/latest/meta-data";
    await assert.rejects(() => redeLocal.abrir(`${origemFake}/redir`), /Endereço bloqueado/);
    fake.estado.redirecionarPara = "http://127.0.0.1:8466/api/estado";
    await assert.rejects(() => redeLocal.abrir(`${origemFake}/redir`), /Endereço bloqueado/);
    fake.estado.redirecionarPara = null;
  });

  it("cancelar invalida só a entrada da mesma pessoa e espaço", async () => {
    const app = await gerenciador.criar({ nome: "Nebulosa Azul", endereco: origemFake + "/mcp", permiteLocal: true });
    const dono = { pessoaId: "c_azul", espacoId: "e_azul", permiteLocal: true };
    const iniciar = async () => {
      const resposta = await gerenciador.iniciarEntrada({
        ...dono, conectorId: app.id, redirectUri: "http://localhost:18601/api/conectores/retorno",
      });
      assert.equal(resposta.conectado, false);
      return new URL(resposta.endereco).searchParams.get("state");
    };
    const state = await iniciar();
    gerenciador.entrada.cancelar(app.id, dono.espacoId, "outra_pessoa");
    const cancelada = await gerenciador.concluirRetorno({ ...dono, state, error: "access_denied", code: null });
    assert.match(cancelada.mensagem, /cancelada/);
    const segunda = await iniciar();
    gerenciador.entrada.cancelar(app.id, dono.espacoId, dono.pessoaId);
    const tardia = await gerenciador.concluirRetorno({ ...dono, state: segunda, error: null, code: "atrasado" });
    assert.equal(tardia.ok, false);
    assert.match(tardia.mensagem, /venceu/);
  });
});
