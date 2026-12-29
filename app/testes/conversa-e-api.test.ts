import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { WebSocket } from "ws";
import { type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";
import type {
  Bot,
  EstadoInicial,
  EventoServidor,
  Grupo,
  ItemBiblioteca,
  Mensagem,
  ModeloBot,
  Rotina,
} from "../compartilhado/tipos.ts";

function criarColetorWs(ws: WebSocket): Promise<{
  eventos: EventoServidor[];
  esperar: (predicado: (e: EventoServidor) => boolean, timeoutMs?: number) => Promise<EventoServidor>;
  fechar: () => void;
}> {
  return new Promise((resolve, reject) => {
    const eventos: EventoServidor[] = [];
    const esperas: Array<{ fn: (e: EventoServidor) => boolean; ok: (e: EventoServidor) => void }> = [];

    ws.on("message", (buf) => {
      const ev = JSON.parse(buf.toString("utf8")) as EventoServidor;
      eventos.push(ev);
      for (let i = esperas.length - 1; i >= 0; i--) {
        if (esperas[i].fn(ev)) {
          const item = esperas.splice(i, 1)[0];
          item.ok(ev);
        }
      }
    });

    ws.on("open", () => {
      resolve({
        eventos,
        esperar: (predicado, timeoutMs = 8000) => {
          const ja = eventos.find(predicado);
          if (ja) return Promise.resolve(ja);
          return new Promise<EventoServidor>((ok, err) => {
            const timer = setTimeout(() => err(new Error("Timeout aguardando evento WebSocket")), timeoutMs);
            esperas.push({
              fn: predicado,
              ok: (ev) => {
                clearTimeout(timer);
                ok(ev);
              },
            });
          });
        },
        fechar: () => ws.close(),
      });
    });

    ws.on("error", reject);
  });
}

describe("conversa inteira com motor simulado, modelos, rotas e persistência", () => {
  let tmpDir: string;
  let srv: ServidorDeTeste;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-e2e-"));
    srv = await subirServidor({ pastaDados: tmpDir });
  });

  after(async () => {
    await srv.fechar();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("sobe com o Timo principal, conversa completa com streaming e todos os comandos simulados", async () => {
    const ws = await criarColetorWs(srv.dona.aoVivo(srv.aoVivo));
    try {
      await ws.esperar((e) => e.tipo === "ola");

      const estado = (await (await srv.fetch(`${srv.url}/api/estado`)).json()) as EstadoInicial;
      assert.equal(estado.bots.length, 1);
      const timo = estado.bots[0];
      assert.equal(timo.nome, "Timo");
      assert.equal(timo.forma, "bolinha");
      assert.equal(timo.cor, "preto");
      assert.equal(timo.principal, true);

      // Boas-vindas inicial
      const iniciais = (await (await srv.fetch(`${srv.url}/api/conversas/${timo.id}/mensagens`)).json()) as {
        mensagens: Mensagem[];
        temMais: boolean;
      };
      assert.equal(iniciais.mensagens.length, 1);
      assert.equal(iniciais.mensagens[0].autor, "bot");

      // 1) Mensagem normal com streaming + balões
      const resMsg = await srv.fetch(`${srv.url}/api/conversas/${timo.id}/mensagens`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: "Olá Timo, tudo bem?" }),
      });
      assert.equal(resMsg.status, 201);

      const evDelta = await ws.esperar((e) => e.tipo === "mensagem.texto");
      assert.equal(evDelta.tipo, "mensagem.texto");
      await ws.esperar((e) => e.tipo === "rodada" && e.rodada.estado === "concluida");

      // 2) /pergunta e resposta no cartão
      const inicioEventosPergunta = ws.eventos.length;
      await srv.fetch(`${srv.url}/api/conversas/${timo.id}/mensagens`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: "/pergunta" }),
      });
      const evPerg = (await ws.esperar(
        (e) =>
          ws.eventos.indexOf(e) >= inicioEventosPergunta &&
          e.tipo === "mensagem" &&
          e.mensagem.tipo === "pergunta",
      )) as Extract<EventoServidor, { tipo: "mensagem" }>;
      assert.ok(evPerg.mensagem.pergunta);
      assert.equal(evPerg.mensagem.pergunta.opcoes.length, 3);

      const rodadaAntesResp = ws.eventos.filter((e) => e.tipo === "rodada" && e.rodada.estado === "concluida").length;
      const resResp = await srv.fetch(`${srv.url}/api/mensagens/${evPerg.mensagem.id}/resposta`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ opcoes: ["op_1"] }),
      });
      assert.equal(resResp.status, 200);
      await ws.esperar(
        () => ws.eventos.filter((e) => e.tipo === "rodada" && e.rodada.estado === "concluida").length > rodadaAntesResp,
      );

      // 3) /rotina
      const evRotIdx = ws.eventos.length;
      await srv.fetch(`${srv.url}/api/conversas/${timo.id}/mensagens`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: "/rotina" }),
      });
      const evRot = (await ws.esperar(
        (e) => ws.eventos.indexOf(e) >= evRotIdx && e.tipo === "rotina",
      )) as Extract<EventoServidor, { tipo: "rotina" }>;
      assert.equal(evRot.rotina.nome, "Resumo matinal");
      assert.ok(evRot.rotina.proximaEm);

      // 4) /pagina -> biblioteca + CSP em /arquivos/:id/
      const evPagIdx = ws.eventos.length;
      await srv.fetch(`${srv.url}/api/conversas/${timo.id}/mensagens`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: "/pagina" }),
      });
      const evItem = (await ws.esperar(
        (e) => ws.eventos.indexOf(e) >= evPagIdx && e.tipo === "item",
      )) as Extract<EventoServidor, { tipo: "item" }>;
      const resIframe = await srv.fetch(`${srv.raiz}${evItem.item.url}`, { headers: { "Sec-Fetch-Dest": "iframe" } });
      assert.equal(resIframe.status, 200);
      const cspPagina = resIframe.headers.get("content-security-policy") ?? "";
      assert.ok(cspPagina.includes("connect-src 'none'"));
      assert.ok(cspPagina.includes("sandbox allow-scripts"), "aberta direto numa aba também fica isolada");
      assert.ok(!cspPagina.includes("https:"), "nada de fora carrega dentro de uma página de bot");
      assert.ok((await resIframe.text()).includes("Painel de exemplo"));

      // 5) /lembrar
      const evMemIdx = ws.eventos.length;
      await srv.fetch(`${srv.url}/api/conversas/${timo.id}/mensagens`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: "/lembrar Cliente prefere entregas às sextas" }),
      });
      await ws.esperar((e) => ws.eventos.indexOf(e) >= evMemIdx && e.tipo === "conhecimento");
      const conhec = (await (await srv.fetch(`${srv.url}/api/bots/${timo.id}/conhecimento`)).json()) as {
        memorias: Array<{ texto: string }>;
      };
      assert.ok(conhec.memorias.some((m) => m.texto.includes("entregas às sextas")));

      // 6) /aprovacao com o Gmail desligado neste bot -> recusado sem nem perguntar
      const evSemAppIdx = ws.eventos.length;
      await srv.fetch(`${srv.url}/api/conversas/${timo.id}/mensagens`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: "/aprovacao" }),
      });
      await ws.esperar(
        (e) => ws.eventos.indexOf(e) >= evSemAppIdx && e.tipo === "rodada" && e.rodada.estado === "concluida",
      );
      assert.ok(
        !ws.eventos.slice(evSemAppIdx).some((e) => e.tipo === "mensagem" && e.mensagem.tipo === "aprovacao"),
        "aplicativo desligado não pode gerar pedido de aprovação",
      );

      // Com o Gmail ligado -> cartão pendente -> aprovar com sempre=true
      await srv.fetch(`${srv.url}/api/bots/${timo.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conectores: ["claude:claude.ai Gmail"] }),
      });
      const evAprIdx = ws.eventos.length;
      await srv.fetch(`${srv.url}/api/conversas/${timo.id}/mensagens`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: "/aprovacao" }),
      });
      const evApr = (await ws.esperar(
        (e) =>
          ws.eventos.indexOf(e) >= evAprIdx &&
          e.tipo === "mensagem" &&
          e.mensagem.tipo === "aprovacao",
      )) as Extract<EventoServidor, { tipo: "mensagem" }>;
      assert.equal(evApr.mensagem.aprovacao?.decisao, "pendente");

      const resDec = await srv.fetch(`${srv.url}/api/mensagens/${evApr.mensagem.id}/decisao`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permitir: true, sempre: true }),
      });
      assert.equal(resDec.status, 200);
      const decMsg = (await resDec.json()) as Mensagem;
      assert.equal(decMsg.aprovacao?.decisao, "permitida");
      await ws.esperar(
        (e) =>
          ws.eventos.indexOf(e) >= evAprIdx &&
          e.tipo === "rodada" &&
          e.rodada.estado === "concluida",
      );

      const perms = (await (await srv.fetch(`${srv.url}/api/permissoes`)).json()) as Array<{
        padrao: string;
        acao: string;
      }>;
      assert.ok(
        perms.some((p) => p.padrao === "mcp__claude_ai_Gmail__send_message" && p.acao === "nunca_perguntar"),
      );

      // 7) /erro
      const evErrIdx = ws.eventos.length;
      await srv.fetch(`${srv.url}/api/conversas/${timo.id}/mensagens`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: "/erro" }),
      });
      const evErr = await ws.esperar(
        (e) => ws.eventos.indexOf(e) >= evErrIdx && e.tipo === "rodada" && e.rodada.estado === "erro",
      );
      assert.equal(evErr.tipo, "rodada");
    } finally {
      ws.fechar();
    }
  });

  it("importa modelos (catálogo e Grok Bot), exporta e cobre rotas restantes", async () => {
    // Catálogo de modelos
    const modelos = (await (await srv.fetch(`${srv.url}/api/modelos`)).json()) as ModeloBot[];
    assert.ok(modelos.length > 0, "esperava modelos em app/modelos/*.json");

    const primeiroModelo = modelos[0];
    const detalhe = (await (await srv.fetch(`${srv.url}/api/modelos/${primeiroModelo.id}`)).json()) as ModeloBot;
    assert.equal(detalhe.id, primeiroModelo.id);

    const resImp = await srv.fetch(`${srv.url}/api/modelos/${primeiroModelo.id}/importar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nome: "Bot do Catálogo" }),
    });
    assert.equal(resImp.status, 201);
    const botImportado = (await resImp.json()) as Bot;
    assert.equal(botImportado.nome, "Bot do Catálogo");

    // Rotinas importadas de modelo nascem pausadas
    const ativ = (await (await srv.fetch(`${srv.url}/api/bots/${botImportado.id}/atividade`)).json()) as {
      rotinas: Rotina[];
      rodadas: unknown[];
      sugestoes: string[];
    };
    for (const r of ativ.rotinas) {
      assert.equal(r.ativa, false);
    }

    // Exportar e reimportar
    const exportado = (await (await srv.fetch(`${srv.url}/api/bots/${botImportado.id}/exportar`)).json()) as ModeloBot;
    assert.equal(exportado.versao, 1);
    assert.equal(exportado.nome, "Bot do Catálogo");

    // Importar formato Grok Bot e recusar se tiver token
    const resGrokOk = await srv.fetch(`${srv.url}/api/importar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Migrado Grok",
        instructions: "Fale de forma objetiva.",
        memories: ["Gosta de relatórios curtos"],
        routines: [{ name: "Pulso", instructions: "Checar métricas", cron: "0 9 * * 1", when: "Segundas às 9h" }],
      }),
    });
    assert.equal(resGrokOk.status, 201);
    const botGrok = (await resGrokOk.json()) as Bot;
    const ativGrok = (await (await srv.fetch(`${srv.url}/api/bots/${botGrok.id}/atividade`)).json()) as {
      rotinas: Rotina[];
    };
    assert.equal(ativGrok.rotinas.length, 1);
    assert.equal(ativGrok.rotinas[0].ativa, false);

    const resGrokBad = await srv.fetch(`${srv.url}/api/importar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Vazado", password: "minha-senha-super-secreta" }),
    });
    assert.equal(resGrokBad.status, 400);

    // Anexos, grupos, seções, preferências, conectores, uso e busca
    const resAnexo = await srv.fetch(`${srv.url}/api/anexos`, {
      method: "POST",
      headers: { "X-Nome": encodeURIComponent("notas.txt"), "Content-Type": "text/plain" },
      body: "Conteúdo do anexo de teste",
    });
    assert.equal(resAnexo.status, 201);
    const anexo = (await resAnexo.json()) as { id: string; url: string };
    const resBaixar = await srv.fetch(`${srv.raiz}${anexo.url}`);
    assert.equal(await resBaixar.text(), "Conteúdo do anexo de teste");

    const comEmoji = await srv.fetch(`${srv.url}/api/anexos`, {
      method: "POST",
      headers: { "X-Nome": encodeURIComponent("reunião 📄.txt"), "Content-Type": "text/plain" },
      body: "ata",
    });
    const baixado = await srv.fetch(`${srv.raiz}${((await comEmoji.json()) as { url: string }).url}`);
    assert.equal(baixado.status, 200);
    assert.match(baixado.headers.get("content-disposition")!, /^inline; .*filename\*=UTF-8''reuni%C3%A3o%20%F0%9F%93%84\.txt$/);

    const grupo = (await (
      await srv.fetch(`${srv.url}/api/grupos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome: "Time", membros: [botImportado.id, botGrok.id] }),
      })
    ).json()) as Grupo;
    assert.ok(grupo.id.startsWith("g_"));

    const resPref = await srv.fetch(`${srv.url}/api/preferencias`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nome: "Marina", tema: "escuro" }),
    });
    assert.equal(resPref.status, 200);

    const resUso = await srv.fetch(`${srv.url}/api/uso?dias=7&por=bot`);
    assert.equal(resUso.status, 200);
    const uso = (await resUso.json()) as { total: { rodadas: number } };
    assert.ok(uso.total.rodadas > 0);

    const resBusca = await srv.fetch(`${srv.url}/api/busca?q=Painel`);
    assert.equal(resBusca.status, 200);
    const busca = (await resBusca.json()) as { itens: ItemBiblioteca[] };
    assert.ok(busca.itens.some((i) => i.nome === "Painel de exemplo"));

    // Cobertura completa das demais rotas REST do contrato
    const timo = srv.repoBots.buscarPrincipal()!;

    // Bots: criar, editar, principal, ordem, remover
    const botExtra = (await (
      await srv.fetch(`${srv.url}/api/bots`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome: "Bot Extra", forma: "nuvem", cor: "azul", resumo: "Teste" }),
      })
    ).json()) as Bot;
    assert.equal(botExtra.nome, "Bot Extra");
    assert.equal(
      (
        await srv.fetch(`${srv.url}/api/bots/${botExtra.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ resumo: "Resumo atualizado" }),
        })
      ).status,
      200,
    );
    assert.equal((await srv.fetch(`${srv.url}/api/bots/${botExtra.id}/principal`, { method: "POST" })).status, 200);
    assert.equal((await srv.fetch(`${srv.url}/api/bots/${timo.id}/principal`, { method: "POST" })).status, 200);
    assert.equal(
      (
        await srv.fetch(`${srv.url}/api/bots/ordem`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: [timo.id, botImportado.id, botGrok.id, botExtra.id] }),
        })
      ).status,
      200,
    );

    // Conversas: lida, nao-lida, rascunho, parar, paginacao ?antes&limite, reacao
    assert.equal((await srv.fetch(`${srv.url}/api/conversas/${timo.id}/nao-lida`, { method: "POST" })).status, 200);
    assert.equal((await srv.fetch(`${srv.url}/api/conversas/${timo.id}/lida`, { method: "POST" })).status, 200);
    assert.equal(
      (
        await srv.fetch(`${srv.url}/api/conversas/${timo.id}/rascunho`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ texto: "rascunho salvo" }),
        })
      ).status,
      200,
    );
    assert.equal((await srv.fetch(`${srv.url}/api/conversas/${timo.id}/parar`, { method: "POST" })).status, 200);
    const pag1 = (await (await srv.fetch(`${srv.url}/api/conversas/${timo.id}/mensagens?limite=2`)).json()) as {
      mensagens: Mensagem[];
      temMais: boolean;
    };
    assert.equal(pag1.mensagens.length, 2);
    assert.equal(pag1.temMais, true);
    const pag2 = (await (
      await srv.fetch(`${srv.url}/api/conversas/${timo.id}/mensagens?antes=${pag1.mensagens[0].id}&limite=2`)
    ).json()) as { mensagens: Mensagem[] };
    assert.ok(pag2.mensagens.length >= 1);
    assert.equal(
      (
        await srv.fetch(`${srv.url}/api/mensagens/${pag1.mensagens[0].id}/reacao`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ emoji: "👍" }),
        })
      ).status,
      200,
    );

    // Conhecimento CRUD: rotinas (+ rodar), memorias, habilidades, referencias
    const rot = (await (
      await srv.fetch(`${srv.url}/api/bots/${timo.id}/rotinas`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome: "Check semanal",
          instrucoes: "Ver metas",
          cron: "0 10 * * 1",
          quando: "Segundas às 10:00",
        }),
      })
    ).json()) as Rotina;
    assert.equal(
      (
        await srv.fetch(`${srv.url}/api/rotinas/${rot.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ativa: false }),
        })
      ).status,
      200,
    );
    assert.equal((await srv.fetch(`${srv.url}/api/rotinas/${rot.id}/rodar`, { method: "POST" })).status, 202);
    assert.equal((await srv.fetch(`${srv.url}/api/rotinas/${rot.id}`, { method: "DELETE" })).status, 200);

    const mem = (await (
      await srv.fetch(`${srv.url}/api/bots/${timo.id}/memorias`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: "Memória manual" }),
      })
    ).json()) as { id: string };
    assert.equal(
      (
        await srv.fetch(`${srv.url}/api/memorias/${mem.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ texto: "Memória editada" }),
        })
      ).status,
      200,
    );
    assert.equal((await srv.fetch(`${srv.url}/api/memorias/${mem.id}`, { method: "DELETE" })).status, 200);

    const hab = (await (
      await srv.fetch(`${srv.url}/api/bots/${timo.id}/habilidades`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome: "triagem", descricao: "Triagem", conteudo: "Passo 1" }),
      })
    ).json()) as { id: string };
    assert.equal(
      (
        await srv.fetch(`${srv.url}/api/habilidades/${hab.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conteudo: "Passo 1 e 2" }),
        })
      ).status,
      200,
    );
    assert.equal((await srv.fetch(`${srv.url}/api/habilidades/${hab.id}`, { method: "DELETE" })).status, 200);

    const ref = (await (
      await srv.fetch(`${srv.url}/api/bots/${timo.id}/referencias`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome: "Docs", tipo: "link", valor: "https://example.com" }),
      })
    ).json()) as { id: string };
    assert.equal(
      (
        await srv.fetch(`${srv.url}/api/referencias/${ref.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nome: "Docs v2" }),
        })
      ).status,
      200,
    );
    assert.equal((await srv.fetch(`${srv.url}/api/referencias/${ref.id}`, { method: "DELETE" })).status, 200);

    // Seções, grupos PATCH/DELETE, biblioteca PATCH/DELETE, conectores, permissões, motores
    const sec = (await (
      await srv.fetch(`${srv.url}/api/secoes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome: "Trabalho" }),
      })
    ).json()) as { id: string };
    assert.equal(
      (
        await srv.fetch(`${srv.url}/api/secoes/${sec.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nome: "Projetos" }),
        })
      ).status,
      200,
    );
    assert.equal((await srv.fetch(`${srv.url}/api/secoes/${sec.id}`, { method: "DELETE" })).status, 200);

    assert.equal(
      (
        await srv.fetch(`${srv.url}/api/grupos/${grupo.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nome: "Time Principal", fixado: true }),
        })
      ).status,
      200,
    );
    const grupoTemp = (await (
      await srv.fetch(`${srv.url}/api/grupos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome: "Temp", membros: [botExtra.id] }),
      })
    ).json()) as Grupo;
    assert.equal((await srv.fetch(`${srv.url}/api/grupos/${grupoTemp.id}`, { method: "DELETE" })).status, 200);

    const itensBib = (await (await srv.fetch(`${srv.url}/api/biblioteca?botId=${timo.id}`)).json()) as ItemBiblioteca[];
    assert.ok(itensBib.length >= 1);
    assert.equal(
      (
        await srv.fetch(`${srv.url}/api/itens/${itensBib[0].id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fixado: true }),
        })
      ).status,
      200,
    );
    assert.equal((await srv.fetch(`${srv.url}/api/itens/${itensBib[0].id}`, { method: "DELETE" })).status, 200);

    assert.equal((await srv.fetch(`${srv.url}/api/motores`)).status, 200);
    assert.equal((await srv.fetch(`${srv.url}/api/conectores`)).status, 200);
    const con = (await (
      await srv.fetch(`${srv.url}/api/conectores`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome: "MeuMCP", endereco: "http://localhost:9999/mcp" }),
      })
    ).json()) as { id: string };
    assert.equal((await srv.fetch(`${srv.url}/api/conectores/${con.id}`, { method: "DELETE" })).status, 200);

    const perm = (await (
      await srv.fetch(`${srv.url}/api/permissoes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ padrao: "WebFetch", acao: "negar", descricao: "Sem fetch" }),
      })
    ).json()) as { id: string };
    assert.equal((await srv.fetch(`${srv.url}/api/permissoes/${perm.id}`, { method: "DELETE" })).status, 200);

    assert.equal((await srv.fetch(`${srv.url}/api/bots/${botExtra.id}`, { method: "DELETE" })).status, 200);
  });

  it("sobrevive a fechar e abrir o servidor com a mesma pasta de dados", async () => {
    const antes = (await (await srv.fetch(`${srv.url}/api/estado`)).json()) as EstadoInicial;
    await srv.fechar();

    srv = await subirServidor({ pastaDados: tmpDir });

    const depois = (await (await srv.fetch(`${srv.url}/api/estado`)).json()) as EstadoInicial;
    assert.equal(depois.bots.length, antes.bots.length);
    assert.equal(depois.preferencias.nome, "Marina");
    assert.equal(depois.grupos.length, antes.grupos.length);
  });
});
