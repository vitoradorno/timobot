import path from "node:path";
import type { Bot, Preferencias } from "../../compartilhado/tipos.ts";
import type { Acesso } from "../ia/acesso.ts";
import type { ContextoRodadaMcp, ServidorMcp } from "../mcp.ts";
import type { FerramentasDaRodada, Motor, PedidoRodada } from "../motores/tipos.ts";
import type { ServicosRodada } from "./executar.ts";
import { montarInstrucoesSistema } from "./instrucoes.ts";
import { retomar } from "./retomada.ts";
import type { TarefaRodada } from "./rodadas.ts";

export function ferramentasDaRodada(mcp: ServidorMcp, ctx: ContextoRodadaMcp): FerramentasDaRodada {
  return {
    listar: () => mcp.listar(ctx),
    async chamar(nome, args, sinal) {
      try {
        if (!mcp.listar(ctx).some((f) => f.nome === nome)) {
          return { erro: true, conteudo: [{ type: "text", text: "Esta ferramenta não está disponível para este bot." }] };
        }
        const r = await mcp.chamar(ctx, nome, args, sinal);
        return { erro: !!r.erro, conteudo: r.conteudo ?? [{ type: "text", text: r.texto }] };
      } catch (e) {
        return { erro: true, conteudo: [{ type: "text", text: e instanceof Error ? e.message : "A ferramenta falhou. Tente de novo." }] };
      }
    },
    async conferirWeb(url, sinal) {
      const decisao = await mcp.conferirWebFetch(ctx, url, sinal);
      if (decisao.behavior === "deny") return { permitir: false, motivo: decisao.message };
      ctx.dados.marcarLeituraDeFora();
      return { permitir: true };
    },
  };
}

export function prepararPedido(
  s: ServicosRodada, tarefa: TarefaRodada, bot: Bot, prefs: Preferencias,
  motor: Motor, acesso: Acesso, ctx: ContextoRodadaMcp, mensagem: string,
  anexos: Array<{ caminho: string }>, limpa: boolean, reserva: boolean,
) {
  const { credencial } = acesso;
  const destino = {
    botId: bot.id, conversaId: tarefa.conversaId, motor: motor.id,
    credencial: credencial.tipo === "chave" ? credencial.id : "conta",
  };
  const guarda = !limpa && !motor.semSessao;
  const anterior = guarda ? s.sessoes.buscar(destino) : null;
  const leitura = limpa ? null : s.sessoes.ler(tarefa.conversaId, anterior?.vistaAte ?? null,
    [...tarefa.mensagens, ...s.naFila()]);
  const contexto = retomar(leitura?.linhas ?? [], s.repoMensagens, bot.id, prefs.fuso);
  const ferramentas = ferramentasDaRodada(s.mcp, ctx);
  const nomes = ferramentas.listar().map((f) => f.nome);
  if (motor.id === "api") nomes.push("arquivo_ler", "arquivo_listar", "arquivo_escrever", "arquivo_trocar_trecho", "web_ler");
  const sistema = montarInstrucoesSistema({
    bot, preferencias: prefs, memorias: s.repoConhecimento.paraInstrucoes(bot.id, tarefa.pessoaId),
    habilidades: s.repoConhecimento.listarHabilidades(bot.id), referencias: s.repoConhecimento.listarReferencias(bot.id),
    outrosBots: s.repoBots.listar(), aplicativos: s.motores.aplicativosDoBot(bot),
    time: s.espaco.tipo === "time" ? s.espaco.pessoas().map((p) => p.nome) : undefined,
    ferramentas: nomes,
  });
  let sessao = anterior?.sessao ?? null;
  const pedido: PedidoRodada = {
    rodadaId: tarefa.rodadaId, botId: bot.id, conversaId: tarefa.conversaId, sessao,
    pasta: ctx.pastaBot, sistema, credencial, ferramentas,
    historico: motor.semSessao ? contexto.historico : undefined,
    mensagem: (motor.semSessao ? "" : contexto.bloco) + mensagem,
    anexos: anexos.map((a) => path.join(ctx.pastaBot, a.caminho)),
    modelo: acesso.modelo,
    esforco: bot.esforco ?? (bot.motor === prefs.motorPadrao ? prefs.esforcoPadrao : null),
    mcpUrl: `http://127.0.0.1:${s.portaAtual}${s.config.base}/mcp/${ctx.codigo}`,
    conectores: bot.conectores,
    manterVivo: !limpa,
    sinal: ctx.sinal,
  };
  // Uma reserva não muda a chave padrão das próximas conversas.
  if (credencial.tipo === "chave" && !reserva) s.motores.chaves.repo.usada(credencial.id);
  return {
    pedido,
    recebeuSessao(id: string) {
      if (guarda && id) sessao = id;
    },
    concluir() {
      if (guarda && sessao && leitura) s.sessoes.salvar(destino, sessao, leitura.concluir(tarefa.rodadaId, s.naFila()));
    },
  };
}
