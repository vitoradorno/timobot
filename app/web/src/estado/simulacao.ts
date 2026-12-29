import { novaAba } from "../telas/conversa/Abas.logica";
import type { Conversa } from "@comum/tipos";
import type { Mensagem } from "@comum/tipos";
import type { Definir, Ler } from "./fatias/apoio";
import { uid } from "./fatias/apoio";

/* Resposta de mentira do modo de exemplo (?exemplo): deixa ver a conversa inteira sem servidor. */

const timersSimulados = new Map<string, number[]>();

export function simularResposta(
  { conversaId, texto, citacao, anexos }: Pick<Mensagem, "conversaId" | "texto" | "citacao" | "anexos">,
  set: Definir,
  get: Ler,
) {
  const extra = get().conversas.find(c => c.id === conversaId);
  const botId = extra?.botId ?? conversaId;
  const estado = extra?.estado ?? get().bots.find(b => b.id === conversaId)?.estado;
  const corrigindo = estado === "trabalhando" || estado === "preparando";
  if (corrigindo) pararSimulacao(conversaId);
  const msgVoce: Mensagem = {
    id: uid("m"),
    conversaId,
    autor: "voce",
    noMeio: corrigindo ? "entregue" : null,
    botId: null,
    tipo: "texto",
    texto,
    citacao,
    anexos,
    pergunta: null,
    aprovacao: null,
    itemId: null,
    evento: null,
    cartao: null,
    pessoa: null,
    canal: null,
    reacao: null,
    rodadaId: null,
    parcial: false,
    criadaEm: new Date().toISOString(),
  };
  set((st) => ({
    mensagensPorConversa: {
      ...st.mensagensPorConversa,
      [conversaId]: [...(st.mensagensPorConversa[conversaId] ?? []), msgVoce],
    },
    conversas: st.conversas.map(c => c.id === conversaId ? { ...c, estado: "preparando", ultima: { texto, autor: "voce", em: msgVoce.criadaEm } } : c),
    bots: st.bots.map((b) =>
      b.id === conversaId
        ? { ...b, estado: "preparando", atividade: null, ultima: { texto, autor: "voce", em: msgVoce.criadaEm } }
        : b,
    ),
  }));

  // Simulação realista no modo de desenvolvimento sem backend
  const timers: number[] = [];
  timers.push(
    window.setTimeout(() => {
      set((st) => ({
        conversas: st.conversas.map(c => c.id === conversaId ? { ...c, estado: "trabalhando", atividade: "Analisando seu pedido" } : c),
        mensagensPorConversa: { ...st.mensagensPorConversa, [conversaId]: st.mensagensPorConversa[conversaId].map(m => m.id === msgVoce.id && corrigindo ? { ...m, noMeio: "lida" } : m) },
        bots: st.bots.map((b) =>
          b.id === conversaId ? { ...b, estado: "trabalhando", atividade: "Analisando seu pedido" } : b,
        ),
      }));
    }, 700),
  );

  timers.push(
    window.setTimeout(() => {
      const botAlvo = get().bots.find((b) => b.id === botId);
      const respostaId = uid("mb");
      const textoFinal = texto.includes("/pergunta")
        ? "Antes de seguir, escolhe uma opção abaixo."
        : texto.includes("/rotina")
          ? "Pronto! Deixei uma rotina configurada e pausada no painel direito."
          : `Entendido! Recebi "${texto}". No modo conectado ao servidor local, vou executar isso usando ${botAlvo?.motor ?? "seu motor configurado"} e guardar o contexto para as próximas conversas.`;

      const msgBot: Mensagem = {
        id: respostaId,
        conversaId,
        autor: "bot",
        botId,
        tipo: "texto",
        texto: "",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: true,
        criadaEm: new Date().toISOString(),
      };
      set((st) => ({
        mensagensPorConversa: {
          ...st.mensagensPorConversa,
          [conversaId]: [...(st.mensagensPorConversa[conversaId] ?? []), msgBot],
        },
      }));

      const palavras = textoFinal.split(" ");
      palavras.forEach((palavra, i) => {
        timers.push(
          window.setTimeout(() => {
            const ultimo = i === palavras.length - 1;
            set((st) => ({
              mensagensPorConversa: {
                ...st.mensagensPorConversa,
                [conversaId]: (st.mensagensPorConversa[conversaId] ?? []).map((m) =>
                  m.id === respostaId
                    ? { ...m, texto: m.texto + (i === 0 ? palavra : " " + palavra), parcial: !ultimo }
                    : m,
                ),
              },
              ...(ultimo
                ? {
                    conversas: st.conversas.map(c => c.id === conversaId ? { ...c, estado: "parado", atividade: null,
                      naoLidas: st.conversaAtivaId === conversaId ? 0 : c.naoLidas + 1,
                      ultima: { texto: textoFinal, autor: "bot", em: new Date().toISOString() } } : c),
                    bots: st.bots.map((b) =>
                      b.id === conversaId
                        ? {
                            ...b,
                            estado: "parado",
                            atividade: null,
                            ultima: { texto: textoFinal, autor: "bot", em: new Date().toISOString() },
                          }
                        : b,
                    ),
                    felizAtePorBot: { ...st.felizAtePorBot, [conversaId]: Date.now() + 6000 },
                  }
                : {}),
            }));
          }, 35 * (i + 1)),
        );
      });
    }, 1600),
  );
  timersSimulados.set(conversaId, timers);
}

export function pararSimulacao(conversaId: string) {
  const ts = timersSimulados.get(conversaId) ?? [];
  ts.forEach((t) => window.clearTimeout(t));
  timersSimulados.delete(conversaId);
}

export function conversasDeExemplo(mensagens: Record<string, Mensagem[]>): Conversa[] {
  const modelo = mensagens.bot_bento?.find(m => m.tipo === "texto");
  if (!modelo) return [];
  return ["Orçamento de janeiro", "Roteiro da reunião", "Fechamento de novembro"].map((titulo, i) => {
    const id = "c_exemplo_" + i;
    const texto = ["Separei as despesas por categoria.", "Começamos pelos resultados da semana?", "Fechei a planilha do mês."][i];
    mensagens[id] = [{ ...modelo, id: id + "_msg", conversaId: id, autor: "bot", botId: "bot_bento", texto, anexos: [], citacao: null }];
    return { ...novaAba("bot_bento"), id, titulo, fixada: i === 0, naoLidas: i === 1 ? 1 : 0,
      arquivadaEm: i === 2 ? modelo.criadaEm : null, ultima: { texto, autor: "bot", em: modelo.criadaEm } };
  });
}
