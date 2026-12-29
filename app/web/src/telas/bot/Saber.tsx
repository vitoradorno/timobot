import { Children, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, Ellipsis, Pencil, Pin, PinOff, Plus, Trash2, Undo2 } from "lucide-react";
import type { Bot } from "@comum/tipos";
import type { Fato, Guia, Revisao } from "../../../../servidor/dados/revisoes";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Cartao } from "@/componentes/Cartao";
import { Chave } from "@/componentes/Chave";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { Menu } from "@/componentes/Menu";
import { api } from "@/estado/api";
import { useLoja } from "@/estado/loja";
import { Editor, Passos, type Edicao } from "./Editor";

const data = (em: string) => new Intl.DateTimeFormat("pt-BR", {
  day: "numeric", month: "long", ...(new Date(em).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
}).format(new Date(em));

function origem(m: Fato | Guia, time: boolean) {
  const quem = m.origem === "bot" ? "Aprendi" : m.origem === "modelo" ? "Veio do modelo" : time ? "O time ensinou" : "Você disse";
  const usos = m.usos === 1 ? "Um uso" : m.usos ? m.usos.toLocaleString("pt-BR") + " usos"
    : m.usadaEm ? "Usada em " + data(m.usadaEm) : "Sem uso";
  return <small>{quem} em {data(m.criadaEm)} · {usos}</small>;
}

function Bloco({ titulo, acao, abrir, children }: { titulo: string; acao?: string; abrir?: () => void; children: ReactNode }) {
  const [tudo, mostrar] = useState(false);
  const linhas = Children.toArray(children);
  return <section className="tb-saber__bloco">
    <div className="tb-saber__linha">
      <h2>{titulo}</h2>
      {acao && <Botao tamanho="sm" variante="fantasma" onClick={abrir} icone={acao === "Editar" ? <Pencil size={14} /> : <Plus size={15} />}>{acao}</Botao>}
    </div>
    <Cartao dividido>
      {tudo ? linhas : linhas.slice(0, 3)}
      {linhas.length > 3 && <button type="button" className="tb-saber__mais" aria-expanded={tudo} onClick={() => mostrar(!tudo)}>
        {tudo ? "Mostrar menos" : "Mostrar mais " + (linhas.length - 3)}
      </button>}
    </Cartao>
  </section>;
}

function Historico({ r, agir, ocupado }: { r: Revisao; agir: (acao: "aprovar" | "recusar" | "desfazer") => void; ocupado: boolean }) {
  const m = r.mudanca!;
  const arquivada = !m.depois && m.tipo === "memoria";
  const nome = m.tipo === "perfil" ? m.depois : m.tipo === "habilidade" ? (m.depois ?? m.antes)!.nome : (m.depois ?? m.antes)!.texto;
  const estado = r.desfeitaEm ? (arquivada ? "Restaurada" : "Desfeita") : r.recusada ? "Recusada" : r.pendente ? "Ideia" :
    arquivada ? "Arquivada" : m.antes ? "Atualização" : m.tipo === "habilidade" ? "Habilidade" : m.tipo === "perfil" ? "Preferência" : "Memória";
  return <article className="tb-saber__revisao">
    <div>
      <small>{estado} · {data(r.em)}</small>
      <p>{nome}</p>
      {m.tipo === "memoria" && m.antes && m.depois && <small>Antes era “{m.antes.texto}”</small>}
      {m.tipo === "habilidade" && m.depois && <><p>{m.depois.descricao}</p><Passos texto={m.depois.conteudo} /></>}
    </div>
    {!r.desfeitaEm && !r.recusada && (r.pendente ? <div className="tb-saber__rodape">
      <Botao disabled={ocupado} variante="fantasma" onClick={() => agir("recusar")}>Recusar</Botao>
      <Botao disabled={ocupado} onClick={() => agir("aprovar")}>Aprovar</Botao>
    </div> : <Botao disabled={ocupado} icone={<Undo2 size={15} />} variante="contorno" onClick={() => agir("desfazer")}>
      {arquivada ? "Restaurar" : "Desfazer"}
    </Botao>)}
  </article>;
}

export function Saber({ bot, historico, time, destaque }: { bot: Bot; historico: boolean; time: boolean; destaque: string | null }) {
  const id = bot.id;
  const fatos = useLoja(s => s.memoriasPorBot[id]);
  const refs = useLoja(s => s.referenciasPorBot[id]) ?? [];
  const perfil = useLoja(s => s.perfilPorBot[id]) ?? "";
  const revisoes = useLoja(s => s.revisoesPorBot[id]) ?? [];
  const carregando = useLoja(s => s.carregandoConhecimento[id]);
  const falha = useLoja(s => s.erroConhecimento[id]);
  const online = useLoja(s => s.conectadoWs);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const foco = useRef<HTMLElement | null>(null);
  const loja = useLoja.getState();
  const abrir = (e: Edicao) => {
    const gatilho = document.activeElement?.closest('[role="menu"]')?.getAttribute("aria-labelledby");
    foco.current = (gatilho && document.getElementById(gatilho)) || document.activeElement as HTMLElement;
    setEdicao(e);
  };
  const fechar = () => {
    setEdicao(null);
    requestAnimationFrame(() => foco.current?.focus());
  };
  const tentar = async (acao: () => Promise<void>) => {
    if (ocupado) return;
    setOcupado(true);
    setErro("");
    try { await acao(); }
    catch (e) { setErro(e instanceof Error ? e.message : "Não foi possível salvar. Tente de novo."); }
    finally { setOcupado(false); }
  };
  const opcoes = (m: Fato | Guia) => {
    const guia = "nome" in m;
    const nome = guia ? m.nome : m.texto;
    const fixar = { fixada: !m.fixada };
    return <Menu alinhar="end" gatilho={<BotaoIcone disabled={ocupado} title="Mais opções" rotulo={"Opções de " + nome}><Ellipsis size={18} /></BotaoIcone>}
      itens={[
        { rotulo: "Editar", icone: <Pencil size={15} />, aoClicar: () => abrir(guia ? { tipo: "habilidade", item: m } : { tipo: "memoria", item: m }) },
        { rotulo: m.fixada ? "Desafixar" : "Fixar", icone: m.fixada ? <PinOff size={15} /> : <Pin size={15} />,
          aoClicar: () => void tentar(() => guia ? loja.editarGuia(m, fixar) : loja.editarMemoria(m, fixar)) },
        { rotulo: "Esquecer", perigo: true, icone: <Trash2 size={15} />, aoClicar: () => abrir({ tipo: "apagar", nome,
          fazer: () => guia ? loja.excluirHabilidade(id, m.id) : loja.excluirMemoria(id, m.id) }) },
      ]} />;
  };

  if (carregando && !fatos) return <div className="tb-saber__esqueleto" role="status" aria-label="Carregando memórias">
    <i /><i /><i /><i />
  </div>;
  const aviso = falha || erro || (!online ? "Sem conexão. Vou tentar de novo." : "");
  const feedback = aviso && <div className="tb-saber__linha" role="alert">
    <span>{aviso}</span><Botao onClick={() => { setErro(""); void loja.carregarConhecimento(id); }}>Atualizar</Botao>
  </div>;
  if (falha && !fatos) return feedback;
  if (historico) return <>
    {feedback}
    {revisoes.length ? <Bloco titulo="Mudanças recentes">
      {[...revisoes].sort((a,b) => Number(b.id === destaque) - Number(a.id === destaque)).map(r => <Historico key={r.id} r={r} ocupado={ocupado}
        agir={acao => void tentar(() => loja.decidirRevisao(id, r.id, acao))} />)}
    </Bloco> : <Cartao><p className="tb-saber__vazio">Ainda não aprendi nada sozinho. Quando você me corrigir, vou mostrar aqui o que mudou.</p></Cartao>}
  </>;

  return <>
    {feedback}
    <Cartao>
      <LinhaDeAjuste titulo="Aprender com as conversas"
        descricao="Guardo detalhes úteis. Antes de mudar como trabalho, pergunto a você."
        controle={<Chave ligada={bot.aprende} rotulo="Aprender com as conversas" desabilitada={ocupado || !online}
          aoMudar={aprende => void tentar(async () => {
            if (loja.modoExemplo) return loja.atualizarBot(id, { aprende });
            const salvo = await api.atualizarBot(id, { aprende });
            useLoja.setState(s => ({ bots: s.bots.map(b => b.id === id ? { ...b, aprende: salvo.aprende } : b) }));
          })} />} />
    </Cartao>
    <Bloco titulo="Sobre você" acao={perfil ? "Editar" : "Adicionar"} abrir={() => abrir({ tipo: "perfil", texto: perfil })}>
      <div className="tb-saber__item"><div>
        <p>{perfil || "Diga como prefere receber as respostas."}</p>
        <small>Suas preferências valem para os bots deste espaço.</small>
      </div></div>
    </Bloco>
    <Bloco titulo="Sobre o trabalho" acao="Adicionar" abrir={() => abrir({ tipo: "memoria" })}>
      {fatos?.length ? [...fatos].sort((a,b) => Number(!!b.fixada) - Number(!!a.fixada)).map(m =>
        <div key={m.id} className="tb-saber__item">
          <div><p>{m.texto}</p>{origem(m, time)}</div>
          {m.fixada && <Pin size={14} aria-label="Fixada" className="tb-saber__fixada" />}{opcoes(m)}
        </div>) : <p className="tb-saber__vazio">Adicione um prazo ou um detalhe que eu deva lembrar.</p>}
    </Bloco>
    <Bloco titulo="Referências" acao="Adicionar" abrir={() => abrir({ tipo: "referencia" })}>
      {refs.length ? refs.map(r => <div key={r.id} className="tb-saber__item">
        <div><p>{r.nome} {r.tipo === "link" && <ArrowUpRight size={14} />}</p><small>{r.valor}</small></div>
        <BotaoIcone title="Remover referência" rotulo={"Remover " + r.nome} onClick={() => abrir({
          tipo: "apagar", nome: r.nome, fazer: () => loja.excluirReferencia(id, r.id),
        })}><Trash2 size={15} /></BotaoIcone>
      </div>) : <p className="tb-saber__vazio">Adicione um link ou um texto para consulta.</p>}
    </Bloco>
    {edicao && <Editor bot={bot} edicao={edicao} fechar={fechar} />}
  </>;
}
