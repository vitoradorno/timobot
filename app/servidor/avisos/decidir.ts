export const padrao = {
  pedidos: true, respostas: true, rotinas: true, som: true, texto: false,
  silencio: false, excecao: true, inicio: "22:00", fim: "07:00",
};
export type PreferenciasAviso = typeof padrao;
export interface Fato {
  tipo: "aprovacao" | "login" | "pergunta" | "ajuda" | "resposta" | "rotina" | "falha" | "iniciativa";
  pessoa: string | null; criador?: string | null; rotinaId?: string | null;
  conversa: string; mensagem?: string; nome: string; texto: string; duracao?: number;
  /** título do aviso dentro do app, quando o bot escreveu um */
  titulo?: string;
}

export const trava = (f: Fato) => ["aprovacao", "login", "pergunta", "ajuda"].includes(f.tipo);
export function destinatarios(f: Fato, administradores: string[], minutos = 0) {
  const dono = f.rotinaId || (!trava(f) && f.tipo !== "resposta") ? f.criador : f.pessoa;
  if (minutos >= 10 && trava(f)) return administradores.filter(id => id !== dono);
  return dono ? [dono] : [];
}

export function decidir(f: Fato, p: PreferenciasAviso, fuso: string, visivel: boolean, presente: boolean, agora: number) {
  if (visivel) return null;
  const pedido = trava(f);
  if (pedido ? !p.pedidos : f.tipo === "resposta" ? !p.respostas || (presente && (f.duracao ?? 0) <= 15000) : !p.rotinas)
    return null;
  if (p.silencio && !(pedido && p.excecao)) {
    const hora = new Intl.DateTimeFormat("pt-BR", {
      timeZone: fuso, hourCycle: "h23", hour: "2-digit", minute: "2-digit",
    }).format(agora);
    if (p.inicio <= p.fim ? hora >= p.inicio && hora < p.fim : hora >= p.inicio || hora < p.fim) return null;
  }
  return { titulo: f.nome.slice(0, 64), texto: p.texto ? f.texto.slice(0, 240) : "", pedido,
    aprovar: p.texto && f.tipo === "aprovacao", som: p.som };
}

export interface Recente { conversa: string; nome: string; em: number }
export function juntar(antes: Recente[], novo: Recente) {
  const lista = antes.filter(r => novo.em - r.em < 60000 && r.conversa !== novo.conversa);
  lista.push(novo);
  const titulo = lista.length > 3 ? `${lista[0].nome}, ${lista[1].nome} e mais ${lista.length - 2} têm novidade` : null;
  return { lista, titulo };
}
