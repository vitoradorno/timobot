import type { DatabaseSync } from "node:sqlite";
import type { ItemParaVoce } from "../compartilhado/paravoce.ts";
import type { EventoServidor } from "../compartilhado/tipos.ts";
import type { Barramento } from "./barramento.ts";
import { quemPede } from "./dados/leitura.ts";
import type { RepoMensagens } from "./dados/mensagens.ts";
import { RepoParaVoce } from "./dados/paravoce.ts";

const porEspaco = new WeakMap<Barramento, ParaVoce>();
export const paraVoceDe = (b: Barramento) => porEspaco.get(b);

export class ParaVoce {
  readonly repo: RepoParaVoce;
  readonly parar: () => void;

  constructor(db: DatabaseSync, mensagens: Pick<RepoMensagens, "buscar">, private barramento: Barramento) {
    this.repo = new RepoParaVoce(db, mensagens);
    this.repo.restaurar();
    porEspaco.set(barramento, this);
    const anterior = barramento.personalizar;
    barramento.personalizar = (ev, pessoa) => ev.tipo === "paravoce"
      ? { ...ev, resumo: this.repo.resumo(pessoa) }
      : anterior?.(ev, pessoa) ?? ev;
    const desligar = barramento.ouvir((ev) => this.ouvir(ev));
    this.parar = () => {
      desligar();
      porEspaco.delete(barramento);
      barramento.personalizar = anterior;
    };
  }

  private ouvir(ev: EventoServidor) {
    if (ev.tipo === "mensagem") {
      const m = ev.mensagem;
      if (m.pergunta || m.aprovacao || m.cartao?.tipo === "ajuda") this.publicar(this.repo.sincronizar(m, quemPede()));
    } else if (ev.tipo === "mensagem.removida") {
      this.publicar(this.repo.resolver(ev.id, null));
    } else if (ev.tipo === "rodada" && ["erro", "interrompida"].includes(ev.rodada.estado)) {
      for (const item of this.repo.interromper(ev.rodada.id)) this.publicar(item);
    } else if (ev.tipo === "conversa.removida") {
      this.atualizar();
    } else if (ev.tipo === "bot.removido" || ev.tipo === "grupo.removido") {
      if (this.repo.retirar(ev.id)) this.atualizar();
    } else if (ev.tipo === "rotina" && ev.rotina.ultimoEstado === "erro" && ev.rotina.ultimaEm) {
      const r = ev.rotina;
      // A mesma execução volta em edições e na pausa automática. Só conta uma vez.
      this.avisar({ tipo: "falha", botId: r.botId, conversaId: r.botId, rotinaId: r.id,
        titulo: r.pausadaPor ? `“${r.nome}” foi pausada` : `“${r.nome}” falhou`,
        texto: r.pausadaPor || "Abra a rotina para conferir o que aconteceu." }, ev.rotina.ultimaEm);
    }
  }

  contexto(bot: string, rodada: string) {
    return this.repo.contexto(bot, this.repo.rotinaDaRodada(rodada));
  }

  avisar(...args: Parameters<RepoParaVoce["avisar"]>) {
    const item = this.repo.avisar(...args);
    this.publicar(item);
    return item;
  }

  atualizar(pessoa?: string) {
    const evento = { tipo: "paravoce", resumo: this.repo.resumo(pessoa ?? ""), item: null } as const;
    if (pessoa) this.barramento.emitirPara(pessoa, evento);
    else this.barramento.emitir(evento);
  }

  private publicar(item: ItemParaVoce | null) {
    if (item) this.barramento.emitir({ tipo: "paravoce", resumo: this.repo.resumo(""), item });
  }
}
