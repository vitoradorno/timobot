import { setTimeout as aguardar } from "node:timers/promises";
import { Recados, type RecadoPronto } from "./recados.ts";
import crypto from "node:crypto";
import type { EstadoMotor } from "../../compartilhado/tipos.ts";
import type { EventoMotor, Motor, PedidoRodada } from "./tipos.ts";

function esperar(ms: number, sinal: AbortSignal) {
  return aguardar(ms, undefined, { signal: sinal });
}

async function chamarMcp(
  mcpUrl: string,
  ferramenta: string,
  argumentos: Record<string, unknown>,
  sinal: AbortSignal,
): Promise<{ ok: boolean; texto: string }> {
  const res = await fetch(mcpUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream, application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: crypto.randomUUID(),
      method: "tools/call",
      params: { name: ferramenta, arguments: argumentos },
    }),
    signal: sinal,
  });

  const corpo = await res.text();
  // O endpoint tools/call responde em SSE (`data: {...}\n\n`).
  let payload: Record<string, unknown> | null = null;
  for (const linha of corpo.split(/\r?\n/)) {
    if (linha.startsWith("data:")) {
      const trecho = linha.slice(5).trim();
      if (trecho) {
        try {
          payload = JSON.parse(trecho) as Record<string, unknown>;
        } catch {
          // Ignora linha não-JSON.
        }
      }
    }
  }
  if (!payload) {
    try {
      payload = JSON.parse(corpo) as Record<string, unknown>;
    } catch {
      return { ok: false, texto: "Resposta inválida do MCP." };
    }
  }
  const result = payload.result as
    | { isError?: boolean; content?: Array<{ text?: string }> }
    | undefined;
  const texto = result?.content?.map((c) => c.text ?? "").join("\n") ?? "";
  return { ok: !payload.error && !result?.isError, texto };
}

function extrairMensagemUsuario(mensagemComContexto: string): string {
  const idx = mensagemComContexto.indexOf("</contexto>");
  if (idx >= 0) {
    return mensagemComContexto.slice(idx + "</contexto>".length).trim();
  }
  return mensagemComContexto.trim();
}

/** Troca {"ref":"@Comprar agora"} pela referência que a última leitura deu ao elemento com esse nome. */
function resolverRefs(args: Record<string, unknown>, leitura: string): Record<string, unknown> {
  if (typeof args.ref !== "string" || !args.ref.startsWith("@")) return args;
  const nome = args.ref.slice(1);
  const linha = leitura.split("\n").find((l) => l.includes(`"${nome}"`) && /\be\d+ \[/.test(l));
  return { ...args, ref: linha?.match(/\b(e\d+) \[/)?.[1] ?? args.ref };
}

async function* emitirAosPoucos(texto: string, sinal: AbortSignal): AsyncGenerator<EventoMotor> {
  const partes = texto.match(/\S+\s*/g) ?? [texto];
  for (const parte of partes) {
    if (sinal.aborted) return;
    yield { tipo: "texto", acrescimo: parte };
    await esperar(18, sinal);
  }
  yield { tipo: "texto.fim" };
}

export class MotorSimulado implements Motor {
  private readonly recados = new Recados();
  readonly orientar = this.recados.orientar;
  readonly id = "simulado" as const;

  async detectar(): Promise<EstadoMotor> {
    return {
      id: "simulado",
      nome: "Simulado",
      instalado: true,
      conectado: true,
      versao: "1.0.0",
      fonte: "conta",
      ajuda: null,
      modelos: [
        {
          id: "simulado-padrao",
          nome: "Simulado padrão",
          descricao: "Motor local de demonstração e testes sem consumo de cota.",
        },
      ],
      esforcos: ["low", "medium", "high"],
      limites: [],
    };
  }

  async *rodar(p: PedidoRodada): AsyncIterable<EventoMotor> {
    if (p.sinal.aborted) return;
    const fila: RecadoPronto[] = [];
    const fechar = this.recados.abrir(p, r => { fila.push(r); return true; });
    try {
      for await (const ev of this.roteiro(p, fila)) {
        if (ev.tipo === "erro") fechar();
        if (ev.tipo === "uso") {
          while (fila.length && !p.sinal.aborted) {
            const r = fila.shift()!;
            yield { tipo: "recado", id: r.id };
            yield* emitirAosPoucos("Ajustei o plano conforme seu recado: " + extrairMensagemUsuario(r.texto), p.sinal);
          }
          fechar();
        }
        yield ev;
      }
    } catch (erro) {
      if (!p.sinal.aborted) throw erro;
    } finally {
      fechar();
    }
  }

  private async *roteiro(p: PedidoRodada, fila: RecadoPronto[]): AsyncIterable<EventoMotor> {
    const sessaoId = p.sessao ?? `sim_${crypto.randomBytes(6).toString("hex")}`;
    yield { tipo: "sessao", id: sessaoId };

    const textoUsuario = extrairMensagemUsuario(p.mensagem);
    const minusculo = textoUsuario.toLowerCase();

    try {
      if (minusculo.includes("/erro")) {
        yield {
          tipo: "erro",
          texto: "Erro simulado para testar o tratamento de falhas.",
          codigo: "outro",
        };
        return;
      }

      if (minusculo.includes("/demorar")) {
        yield* emitirAosPoucos("Vou montar o plano. Pode me mandar uma correção enquanto isso.", p.sinal);
        await esperar(7800, p.sinal);
        if (!fila.length) yield* emitirAosPoucos("Plano pronto. Primeiro vou separar os materiais, depois revisar e entregar.", p.sinal);
      } else if (minusculo.includes("/usar")) {
        // Roteiro para testes, uma ação por linha: "/usar computador_clicar {"ref":"@Comprar"}", "/esperar 2000", "/dizer texto".
        let leitura = "";
        for (const linha of textoUsuario.split("\n")) {
          const [, comando, resto] = linha.trim().match(/^\/(usar|esperar|dizer)\s+(.+)$/) ?? [];
          if (comando === "esperar") await esperar(Number(resto) || 0, p.sinal);
          if (comando === "dizer") yield* emitirAosPoucos(resto, p.sinal);
          if (comando !== "usar") continue;
          const [, ferramenta, json] = resto.match(/^(\S+)\s*(\{.*\})?$/) ?? [];
          if (!ferramenta) continue;
          const args = resolverRefs(JSON.parse(json ?? "{}") as Record<string, unknown>, leitura);
          const passoId = `p_${crypto.randomBytes(4).toString("hex")}`;
          yield { tipo: "passo", id: passoId, ferramenta, entrada: args };
          const res = await chamarMcp(p.mcpUrl, ferramenta, args, p.sinal);
          leitura = res.texto;
          yield { tipo: "passo.fim", id: passoId, ok: res.ok, resumo: res.texto.slice(0, 160) };
        }
      } else if (minusculo.includes("/pergunta")) {
        const passoId = `p_${crypto.randomBytes(4).toString("hex")}`;
        const args = {
          titulo: "Como você prefere continuar?",
          detalhe: "Escolha uma das opções abaixo para eu seguir na direção certa.",
          opcoes: [
            { rotulo: "Resumo rápido", detalhe: "Direto ao ponto em poucos tópicos" },
            { rotulo: "Plano detalhado", detalhe: "Passo a passo completo com prazos" },
            { rotulo: "Deixar para depois", detalhe: "Só registrar a ideia por enquanto" },
          ],
          multipla: false,
        };
        yield { tipo: "passo", id: passoId, ferramenta: "perguntar", entrada: args };
        const res = await chamarMcp(p.mcpUrl, "perguntar", args, p.sinal);
        yield { tipo: "passo.fim", id: passoId, ok: res.ok, resumo: res.texto };
        yield* emitirAosPoucos("Mandei as opções logo acima. Assim que você escolher, eu continuo.", p.sinal);
      } else if (minusculo.includes("/rotina")) {
        const passoId = `p_${crypto.randomBytes(4).toString("hex")}`;
        const args = {
          nome: "Resumo matinal",
          instrucoes: "Verificar pendências e mandar um resumo curto do dia.",
          cron: "0 9 * * 1-5",
          quando: "Dias úteis às 9:00",
          ativa: true,
        };
        yield { tipo: "passo", id: passoId, ferramenta: "criar_rotina", entrada: args };
        const res = await chamarMcp(p.mcpUrl, "criar_rotina", args, p.sinal);
        yield { tipo: "passo.fim", id: passoId, ok: res.ok, resumo: res.texto };
        yield* emitirAosPoucos(
          "Pronto! Criei a rotina **Resumo matinal** para rodar nos dias úteis às 9:00.\n\nVocê pode editar, pausar ou testar agora mesmo na aba de atividade.",
          p.sinal,
        );
      } else if (minusculo.includes("/pagina")) {
        const passoId = `p_${crypto.randomBytes(4).toString("hex")}`;
        const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Painel rápido</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 24px; color: #111; background: #fafafa; }
    .card { background: #fff; border: 1px solid #e5e5e5; border-radius: 12px; padding: 20px; max-width: 520px; }
    h1 { margin: 0 0 8px; font-size: 20px; }
    p { margin: 0 0 12px; color: #555; }
    ul { margin: 0; padding-left: 18px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Painel de exemplo</h1>
    <p>Página criada pelo motor simulado em sandbox isolado.</p>
    <ul>
      <li>Tudo funciona offline dentro do Timobot</li>
      <li>Sem acesso à rede externa nem à origem do app</li>
    </ul>
  </div>
</body>
</html>`;
        const args = {
          nome: "Painel de exemplo",
          descricao: "Página interativa gerada pelo comando /pagina",
          html,
        };
        yield { tipo: "passo", id: passoId, ferramenta: "criar_pagina", entrada: args };
        const res = await chamarMcp(p.mcpUrl, "criar_pagina", args, p.sinal);
        yield { tipo: "passo.fim", id: passoId, ok: res.ok, resumo: res.texto };
        yield* emitirAosPoucos(
          "Criei a página **Painel de exemplo** e guardei na sua biblioteca.\n\nClique no cartão acima para abrir aqui dentro.",
          p.sinal,
        );
      } else if (minusculo.includes("/lembrar")) {
        const fato = textoUsuario.replace(/\/lembrar/i, "").trim() || "O usuário prefere respostas diretas em português.";
        const passoId = `p_${crypto.randomBytes(4).toString("hex")}`;
        const args = { texto: fato };
        yield { tipo: "passo", id: passoId, ferramenta: "lembrar", entrada: args };
        const res = await chamarMcp(p.mcpUrl, "lembrar", args, p.sinal);
        yield { tipo: "passo.fim", id: passoId, ok: res.ok, resumo: res.texto };
        yield* emitirAosPoucos(`Anotado na memória: "${fato}".`, p.sinal);
      } else if (minusculo.includes("/computador")) {
        const endereco = textoUsuario.replace(/.*\/computador/is, "").trim() || "example.com";
        const passoId = `p_${crypto.randomBytes(4).toString("hex")}`;
        yield { tipo: "passo", id: passoId, ferramenta: "computador_abrir", entrada: { endereco } };
        const res = await chamarMcp(p.mcpUrl, "computador_abrir", { endereco }, p.sinal);
        yield { tipo: "passo.fim", id: passoId, ok: res.ok, resumo: res.texto.slice(0, 200) };
        yield* emitirAosPoucos(
          res.ok ? `Abri ${endereco} no meu computador. Você pode assistir ou assumir o controle quando quiser.` : res.texto,
          p.sinal,
        );
      } else if (minusculo.includes("/aprovacao")) {
        const passoId = `p_${crypto.randomBytes(4).toString("hex")}`;
        const args = {
          tool_name: "mcp__claude_ai_Gmail__send_message",
          input: {
            para: "cliente@exemplo.com",
            assunto: "Proposta revisada",
            corpo: "Oi! Segue a proposta com os ajustes que combinamos. Qualquer dúvida, me chama.",
          },
        };
        yield { tipo: "passo", id: passoId, ferramenta: "pedir_permissao", entrada: args };
        const res = await chamarMcp(p.mcpUrl, "pedir_permissao", args, p.sinal);
        let permitido = false;
        try {
          const dec = JSON.parse(res.texto) as { behavior?: string };
          permitido = dec.behavior === "allow";
        } catch {
          permitido = false;
        }
        yield { tipo: "passo.fim", id: passoId, ok: permitido, resumo: permitido ? "Aprovado" : "Negado" };
        if (permitido) {
          yield* emitirAosPoucos("Permissão confirmada! No motor simulado nada sai de verdade, mas o caminho é este.", p.sinal);
        } else {
          yield* emitirAosPoucos("Entendido, não executei a ação porque você recusou a aprovação.", p.sinal);
        }
      } else {
        const resposta =
          `Recebi sua mensagem: "${textoUsuario.slice(0, 120)}".\n\n` +
          "Estou no motor simulado. Você pode testar os comandos `/demorar`, `/pergunta`, `/rotina`, `/pagina`, `/lembrar`, `/computador`, `/aprovacao` e `/erro`, ou chamar uma ferramenta com `/usar nome {}`.";
        yield* emitirAosPoucos(resposta, p.sinal);
      }

      yield {
        tipo: "uso",
        uso: {
          entrada: Math.max(20, Math.ceil(p.mensagem.length / 4)),
          saida: 45,
          cache: 0,
          custoUsd: 0,
        },
      };
    } catch (erro) {
      if (p.sinal.aborted) return;
      yield {
        tipo: "erro",
        texto: erro instanceof Error ? erro.message : "Falha no motor simulado.",
        codigo: "outro",
      };
    }
  }
}
