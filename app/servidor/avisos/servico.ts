import type { EventoServidor, Mensagem, Rodada } from "../../compartilhado/tipos.ts";
import type { EspacoLigado } from "../espaco.ts";
import { decidir, destinatarios, juntar, type Fato, type Recente } from "./decidir.ts";
import { enviar, type Aviso } from "./enviar.ts";
import type { GuardaDeAvisos } from "./guarda.ts";

/** O que o aplicativo Android recebe pelo fluxo dele. */
export interface Ouvinte { aviso(numero: number, aviso: Aviso): void; fim(): void }

const GUARDADOS = 30;
const VALIDADE_GUARDADOS_MS = 3_600_000;

function titulo(f: Fato) {
  if (f.titulo) return f.titulo;
  if (f.tipo === "aprovacao") return `${f.nome} precisa da sua aprovação`;
  if (f.tipo === "login") return `${f.nome} precisa entrar numa conta`;
  if (f.tipo === "pergunta" || f.tipo === "ajuda") return `${f.nome} precisa de você`;
  return f.nome;
}

const semMarcacao = (texto: string) => texto.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
  .replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim().slice(0, 180);

type Espaco = Pick<EspacoLigado, "id" | "barramento" | "repoMensagens" | "repoBots" | "repoRodadas" | "db">;

function pedido(m: Mensagem) {
  if (m.aprovacao?.decisao === "pendente") return m.aprovacao.login ? "login" : "aprovacao";
  if (m.pergunta?.respostas === null) return "pergunta";
  if (m.cartao?.tipo === "ajuda" && m.cartao.estado === "esperando") return "ajuda";
  return null;
}

export class ServicoDeAvisos {
  private janelas = new Map<string, { conta: string; conversa: string | null; ate: number }>();
  private recentes = new Map<string, Recente[]>();
  private pendentes = new Map<string, NodeJS.Timeout>();
  private desligar: () => void;
  private fechado = false;
  private ultimos = new Map<string, Aviso>();
  private avisadas = new Map<string, number>();
  private aoVivo = new Map<string, Set<Ouvinte>>();
  /** o que saiu há pouco, para o celular que perdeu o sinal não perder o aviso */
  private guardados = new Map<string, { numero: number; em: number; aviso: Aviso }[]>();
  private numero = Date.now();

  constructor(private e: Espaco, readonly guarda: GuardaDeAvisos, private time: boolean,
    private contato: () => string | undefined = () => undefined, private entregar = enviar) {
    e.barramento.notificacaoSoPorPessoa = true;
    this.desligar = e.barramento.ouvir((evento, conta) => this.ouvir(evento, conta));
  }

  /** `depois`: o último aviso que o aparelho recebeu, para mandar o que veio nesse meio tempo. */
  assinar(conta: string, depois: number | null, ouvinte: Ouvinte) {
    const todos = this.aoVivo.get(conta) ?? new Set<Ouvinte>();
    this.aoVivo.set(conta, todos);
    // Aparelho que caiu sem se despedir não pode acumular.
    if (todos.size >= 10) {
      const velho = todos.values().next().value!;
      todos.delete(velho);
      velho.fim();
    }
    todos.add(ouvinte);
    const guardados = this.guardados.get(conta);
    if (!guardados) this.guardados.set(conta, []);
    else if (depois !== null) {
      for (const g of guardados) if (g.numero > depois && Date.now() - g.em < VALIDADE_GUARDADOS_MS) ouvinte.aviso(g.numero, g.aviso);
    }
    return () => { todos.delete(ouvinte); };
  }

  private paraAparelhos(conta: string, aviso: Aviso) {
    const guardados = this.guardados.get(conta);
    if (!guardados) return;
    const numero = ++this.numero;
    guardados.push({ numero, em: Date.now(), aviso });
    if (guardados.length > GUARDADOS) guardados.shift();
    for (const o of this.aoVivo.get(conta) ?? []) o.aviso(numero, aviso);
  }

  fechar() {
    this.fechado = true;
    this.desligar();
    this.e.barramento.notificacaoSoPorPessoa = false;
    for (const todos of this.aoVivo.values()) for (const o of todos) o.fim();
    this.aoVivo.clear();
    for (const t of this.pendentes.values()) clearTimeout(t);
    this.pendentes.clear();
  }

  presenca(conta: string, janela: string, conversa: string | null, ativa: boolean) {
    const chave = conta + ":" + janela;
    this.limpar();
    if (ativa) this.janelas.set(chave, { conta, conversa, ate: Date.now() + 45000 });
    else this.janelas.delete(chave);
  }

  private limpar() {
    for (const [id, j] of this.janelas) if (j.ate <= Date.now()) this.janelas.delete(id);
  }

  private origem(r: Rodada) {
    const autor = r.rotinaId ? this.e.db.prepare("SELECT criada_por FROM rotinas WHERE id=?").get(r.rotinaId)?.criada_por : null;
    return { pessoa: r.pessoaId, rotinaId: r.rotinaId, criador: typeof autor === "string" ? autor : r.pessoaId,
      conversa: r.conversaId, nome: this.e.repoBots.buscar(r.botId)?.nome ?? "Timobot" };
  }

  ouvir(evento: EventoServidor, conta: string | null) {
    if (evento.tipo === "mensagem" || evento.tipo === "mensagem.removida") {
      const m = evento.tipo === "mensagem" ? evento.mensagem : null;
      const id = evento.tipo === "mensagem" ? evento.mensagem.id : evento.id;
      const tipo = m && pedido(m);
      if (!tipo || !m?.rodadaId) {
        clearTimeout(this.pendentes.get(id));
        this.pendentes.delete(id);
        return;
      }
      const r = this.e.repoRodadas.buscar(m.rodadaId);
      if (!r || this.pendentes.has(id)) return;
      const fato: Fato = { ...this.origem(r), tipo, mensagem: id,
        texto: m.aprovacao?.titulo ?? m.pergunta?.titulo ?? (m.cartao?.tipo === "ajuda" ? m.cartao.pedido : m.texto) };
      this.avisar(fato, conta);
      const t = setTimeout(() => {
        this.pendentes.delete(id);
        const atual = this.e.repoMensagens.buscar(id);
        if (this.time && atual && pedido(atual)) this.avisar(fato, null, 10);
      }, 600000);
      t.unref?.();
      this.pendentes.set(id, t);
    }
    if (evento.tipo === "rodada") {
      const r = evento.rodada;
      if (r.rotinaId && r.estado === "erro") {
        this.avisar({ ...this.origem(r), tipo: "falha", texto: "Uma rotina falhou. Abra a conversa para conferir." }, conta);
        return;
      }
      if (r.estado !== "concluida" || !r.terminadaEm) return;
      if (r.origem === "rotina" || r.origem === "iniciativa" || r.rotinaId) {
        // O que o bot já avisou nesta rodada (lista "Para você") não toca de novo.
        if ((this.avisadas.get(r.conversaId) ?? 0) >= Date.parse(r.iniciadaEm)) return;
        const feita = this.e.repoMensagens.listarDaRodada(r.id).findLast(x => x.autor === "bot" && x.tipo !== "erro" && !x.parcial);
        if (feita) this.avisar({ ...this.origem(r), tipo: "rotina", mensagem: feita.id, texto: feita.texto || "Tem novidade na conversa." }, conta);
        return;
      }
      const m = this.e.repoMensagens.listarDaRodada(r.id).findLast(x => x.autor === "bot" && x.tipo === "texto" && !x.parcial);
      if (m) this.avisar({ ...this.origem(r), tipo: "resposta", mensagem: m.id, texto: m.texto,
        duracao: Date.parse(r.terminadaEm) - Date.parse(r.iniciadaEm) }, conta);
    }
    if (evento.tipo === "paravoce") {
      const i = evento.item;
      if (!i || !i.conversaId || i.estado !== "aberto" || !["aviso", "ideia"].includes(i.tipo)) return;
      const autor = i.rotinaId ? this.e.db.prepare("SELECT criada_por FROM rotinas WHERE id=?").get(i.rotinaId)?.criada_por : null;
      this.avisar({ tipo: i.rotinaId ? "rotina" : "iniciativa",
        pessoa: null, criador: typeof autor === "string" ? autor : conta ?? (!this.time ? this.guarda.membros(this.e.id)[0]?.id : null), rotinaId: i.rotinaId,
        conversa: i.conversaId, mensagem: i.mensagemId ?? undefined, texto: i.texto || i.titulo, titulo: i.titulo,
        nome: (i.botId && this.e.repoBots.buscar(i.botId)?.nome) || "Timobot" }, conta);
    }
  }

  avisar(f: Fato, alvo: string | null = null, minutos = 0) {
    this.limpar();
    const membros = this.guarda.membros(this.e.id);
    const admins = this.time ? membros.filter(m => m.papel !== "membro").map(m => m.id) : [];
    for (const id of destinatarios(f, admins, minutos)) {
      if ((alvo && alvo !== id) || !membros.some(m => m.id === id)) continue;
      const { preferencias, fuso } = this.guarda.preferencias(id);
      const abertas = [...this.janelas.values()].filter(j => j.conta === id);
      const aviso = decidir(f, preferencias, fuso, abertas.some(j => j.conversa === f.conversa), abertas.length > 0, Date.now());
      if (!aviso) continue;
      this.avisadas.set(f.conversa, Date.now());
      this.e.barramento.emitirPara(id, { tipo: "notificacao", titulo: titulo(f), texto: semMarcacao(f.texto), conversaId: f.conversa });
      const { lista, titulo: resumo } = juntar(this.recentes.get(id) ?? [], { nome: aviso.titulo, conversa: f.conversa, em: Date.now() });
      this.recentes.set(id, lista);
      const grupo = this.e.id + ":";
      const destino = "/e/" + encodeURIComponent(this.e.id) + "/c/" + encodeURIComponent(f.conversa)
        + (f.mensagem ? "?m=" + encodeURIComponent(f.mensagem) : "");
      const pronto: Aviso = resumo
        ? { titulo: resumo, texto: "", som: aviso.som, pedido: aviso.pedido, agrupar: grupo, tag: grupo + "resumo", destino }
        : { ...aviso, tag: grupo + f.conversa, destino };
      this.paraAparelhos(id, pronto);
      void this.mandar(id, pronto);
    }
  }

  teste(conta: string, id: string) {
    return this.mandar(conta, { titulo: "Timo", texto: "Os avisos estão funcionando.", destino: "/e/" + this.e.id,
      tag: "teste", som: this.guarda.preferencias(conta).preferencias.som }, id);
  }

  private async mandar(conta: string, aviso: Aviso, aparelho?: string) {
    const envios = this.guarda.inscricoes(conta).filter(i => aparelho === undefined || i.id === aparelho);
    // Uma tentativa atrasada nunca deve substituir um aviso mais recente.
    const chave = conta + ":" + aviso.tag;
    this.ultimos.set(chave, aviso);
    const resultados = await Promise.allSettled(envios.map(i => this.entregar(i, this.guarda.par, aviso,
      () => { if (!this.fechado) this.guarda.remover(conta, i.id); }, {
        contato: this.contato(),
        vigente: () => !this.fechado && this.ultimos.get(chave) === aviso && this.guarda.membros(this.e.id).some(m => m.id === conta)
          && this.guarda.inscricoes(conta).some(x => x.id === i.id),
      })));
    if (this.ultimos.get(chave) === aviso) this.ultimos.delete(chave);
    return resultados.some(r => r.status === "fulfilled" && r.value);
  }
}
