import type { EventoMotor, Motor, PedidoRodada } from "../motores/tipos.ts";
import type { Bot, Grupo, Mensagem } from "../../compartilhado/tipos.ts";
import type { DependenciasRotas } from "../rotas/comum.ts";
import type { RepoBots } from "../dados/bots.ts";
import type { TarefaRodada } from "./rodadas.ts";
import { quemPede } from "../dados/leitura.ts";

type Membro = Pick<Bot, "id" | "nome">;
type Vez = { botId: string; pedido?: string; fechar?: boolean };
type Entrada = Pick<TarefaRodada, "mensagem" | "citacao" | "anexos" | "pessoaId"> & { mensagemId: string };
type Rodar = (vez: Vez, dados: Entrada, terminou: (texto: string, parou?: boolean) => void) => string;

function simples(texto: string) {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export function chamados(texto: string, membros: Membro[], exigirArroba = false): string[] {
  const nomes = membros.map(m => simples(m.nome)).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!nomes.length) return [];
  const alternativas = nomes.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const arroba = exigirArroba ? "@" : "@?";
  const padrao = new RegExp("(?<![\\p{L}\\p{N}_@])" + arroba + "(" + alternativas + ")(?![\\p{L}\\p{N}_])", "gu");
  const encontrados = new Set([...simples(texto).matchAll(padrao)].map(m => m[1]));
  return membros.filter(m => encontrados.has(simples(m.nome))).map(m => m.id);
}

/** Só a vez da frente entra na fila do motor. O resto pode mudar enquanto alguém fala. */
export class FilaGrupo {
  private fila: Vez[] = [];
  private ativa?: { vez: Vez; entrada: Entrada; id: string };
  private entrada!: Entrada;
  private falas = 0;
  private espera: Vez[] = [];
  private lider?: string;

  constructor(
    private membros: () => Membro[],
    private rodar: Rodar,
    private perguntar: () => void,
    private liberar: () => void,
  ) {}

  receber(grupo: Grupo, entrada: Entrada) {
    const membros = this.membros();
    this.entrada = entrada;
    this.falas = 0;
    this.lider = grupo.modo === "lider" ? (membros.find(b => b.id === grupo.liderId) ?? membros[0])?.id : undefined;
    const ids = this.lider ? [this.lider] : grupo.modo === "mencao"
      ? chamados(entrada.mensagem, membros) : membros.map(b => b.id);
    this.fila = this.espera.length && /^(sim|continu[ea]m?|pode[m]? continuar)[.! ]*$/i.test(entrada.mensagem)
      ? this.espera : ids.map(botId => ({ botId }));
    this.espera = [];
    if (!this.ativa) this.proxima();
  }

  mudou(rodadaId: string) {
    return this.ativa?.id === rodadaId && this.ativa.entrada !== this.entrada;
  }

  cancelar() {
    this.ativa = undefined;
    this.liberar();
  }

  podePassar(botId: string, rodadaId: string) {
    return !!this.ativa && (!this.ativa.id || this.ativa.id === rodadaId) && this.ativa.entrada === this.entrada &&
      this.lider === botId && this.ativa.vez.botId === botId && !this.ativa.vez.fechar;
  }

  passar(botId: string, rodadaId: string, para: string, pedido: string) {
    if (!this.podePassar(botId, rodadaId)) return false;
    const alvos = this.membros().filter(b => b.id === para || simples(b.nome) === simples(para.replace(/^@/, "")));
    const alvo = alvos[0];
    if (!pedido.trim() || alvos.length !== 1 || alvo.id === botId) return false;
    this.chamar(alvo.id, pedido.trim());
    return true;
  }

  private chamar(botId: string, pedido?: string) {
    const jaVai = this.fila.find(v => v.botId === botId);
    if (jaVai) {
      if (pedido) jaVai.pedido = [jaVai.pedido, pedido].filter(Boolean).join("\n");
      return;
    }
    const fechar = this.fila.at(-1)?.fechar ? this.fila.pop() : undefined;
    this.fila.push({ botId, pedido });
    if (this.lider && botId !== this.lider) this.fila.push(fechar ?? { botId: this.lider, fechar: true });
  }

  private proxima() {
    const membros = this.membros();
    this.fila = this.fila.filter(v => membros.some(b => b.id === v.botId));
    if (!this.fila.length) return this.liberar();
    if (this.falas >= 6) {
      this.espera = this.fila;
      this.fila = [];
      this.perguntar();
      return;
    }
    const vez = this.fila.shift()!;
    const entrada = this.entrada;
    const ativa = this.ativa = { vez, entrada, id: "" };
    ativa.id = this.rodar(vez, entrada, (texto, parou) => {
      if (this.ativa !== ativa) return;
      this.ativa = undefined;
      if (entrada === this.entrada) {
        if (parou) return this.liberar();
        if (texto.trim()) this.falas++;
        if (!vez.fechar) {
          for (const id of chamados(texto, this.membros(), true)) {
            if (id !== vez.botId && id !== this.lider) this.chamar(id);
          }
        }
      }
      this.proxima();
    });
  }
}

const porEspaco = new WeakMap<RepoBots, Map<string, FilaGrupo>>();
export function filaDoGrupo(repo: RepoBots, id: string) {
  return porEspaco.get(repo)?.get(id);
}

/** Uma mensagem nova deixa terminar só a frase que a pessoa já começou a ler. */
export async function* falarNoGrupo(fila: FilaGrupo | undefined, motor: Motor, pedido: PedidoRodada): AsyncGenerator<EventoMotor> {
  if (!fila) return yield* motor.rodar(pedido);
  const pausa = new AbortController();
  const sinal = AbortSignal.any([pedido.sinal, pausa.signal]);
  let noMeio = false;
  if (fila.mudou(pedido.rodadaId)) return;
  for await (const evento of motor.rodar({ ...pedido, sinal })) {
    if (fila.mudou(pedido.rodadaId)) {
      if (!noMeio || evento.tipo !== "texto") {
        pausa.abort();
        return;
      }
      const fim = evento.acrescimo.match(/^.*?(?:[.!?…]+(?=\s|$)|\n)/u);
      if (fim) {
        pausa.abort();
        yield { tipo: "texto", acrescimo: fim[0] };
        return;
      }
    }
    if (evento.tipo === "texto") noMeio = !/[.!?…]\s*$|\n$/u.test(evento.acrescimo);
    if (evento.tipo === "texto.fim") noMeio = false;
    yield evento;
  }
}

export function entregarAoGrupo(
  d: Pick<DependenciasRotas, "repoBots" | "rodadas" | "repoRodadas" | "repoMensagens" | "barramento">,
  grupo: Grupo, msg: Pick<Mensagem, "id" | "texto" | "citacao">, anexos: Entrada["anexos"],
) {
  const conversaId = grupo.id;
  const filas = porEspaco.get(d.repoBots) ?? new Map<string, FilaGrupo>();
  porEspaco.set(d.repoBots, filas);
  const membros = () => (d.repoBots.buscarGrupo(conversaId)?.membros ?? [])
    .map(id => d.repoBots.buscar(id)).filter((b): b is Bot => !!b);
  if (!filas.has(conversaId)) {
    filas.set(conversaId, new FilaGrupo(membros, (vez, entrada, terminou) => {
      const atual = d.repoBots.buscarGrupo(conversaId)!;
      const instrucao = vez.fechar ? "Feche a resposta com o que os colegas trouxeram. Não chame mais ninguém."
        : vez.pedido ? "Pedido de quem coordena: " + vez.pedido
        : atual.modo === "lider" ? "Responda ou use passar_a_vez para chamar um colega. Você voltará para concluir."
        : "Acrescente só o que ainda falta. Se não tiver nada novo, use ficar_quieto.";
      const rodada = d.rodadas.enfileirar({
        ...entrada, conversaId, botId: vez.botId, origem: "grupo", pedidoDaPessoa: entrada.mensagem,
        mensagem: `[Grupo "${atual.nome}". Participam: ${membros().map(b => b.nome).join(", ")}. ${instrucao}] ${entrada.mensagem}`,
        aoTerminar: texto => queueMicrotask(() => {
          const estado = d.repoRodadas.buscar(rodada.id)?.estado;
          const visivel = texto && d.repoMensagens.listarDaRodada(rodada.id).some(m => m.autor === "bot" && m.tipo === "texto");
          terminou(visivel ? texto : "", !estado || estado === "interrompida");
        }),
      });
      return rodada.id;
    }, () => {
      const mensagem = d.repoMensagens.criar({
        conversaId, autor: "sistema", botId: null, tipo: "evento",
        evento: { icone: "info", texto: "Fizemos uma pausa. Quer continuar? Escreva “sim” para retomar.", itens: [] },
      });
      d.barramento.emitir({ tipo: "mensagem", mensagem });
    }, () => filas.delete(conversaId)));
  }
  filas.get(conversaId)!.receber(grupo, {
    pessoaId: quemPede(), mensagemId: msg.id, mensagem: msg.texto || "(enviou anexos)", citacao: msg.citacao, anexos,
  });
  for (const id of grupo.membros) d.rodadas.pararParaOuvir(id, conversaId);
}
