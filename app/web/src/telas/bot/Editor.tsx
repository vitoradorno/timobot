import { useState } from "react";
import { Play } from "lucide-react";
import type { Bot } from "@comum/tipos";
import type { Fato, Guia } from "../../../../servidor/dados/revisoes";
import { Botao } from "@/componentes/Botao";
import { Campo, AreaTexto } from "@/componentes/Campo";
import { Modal } from "@/componentes/Modal";
import { Selecao } from "@/componentes/Selecao";
import { useLoja } from "@/estado/loja";
import { api } from "@/estado/api";

export type Edicao =
  | { tipo: "perfil"; texto: string }
  | { tipo: "memoria"; item?: Fato }
  | { tipo: "habilidade"; item?: Guia }
  | { tipo: "referencia" }
  | { tipo: "ver"; item: Guia }
  | { tipo: "apagar"; nome: string; fazer: () => Promise<void> };

export function Passos({ texto }: { texto: string }) {
  const linhas = texto.split("\n").map(t => t.trim()).filter(t => t && !/^#+\s/.test(t));
  return <ol className="tb-saber__passos">{(linhas.length ? linhas : [texto]).map((l, i) =>
    <li key={i}>{l.replace(/^(?:\d+[.)]|[-*])\s+/, "")}</li>)}</ol>;
}

export function Editor({ bot, edicao: e, fechar }: { bot: Bot; edicao: Edicao; fechar: () => void }) {
  const h = e.tipo === "habilidade" || e.tipo === "ver" ? e.item : undefined;
  const m = e.tipo === "memoria" ? e.item : undefined;
  const [nome, setNome] = useState(h?.nome ?? "");
  const [descricao, setDescricao] = useState(h?.descricao ?? "");
  const [texto, setTexto] = useState(e.tipo === "perfil" ? e.texto : m?.texto ?? h?.conteudo ?? "");
  const [tipo, setTipo] = useState<"texto" | "link">("texto");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const grupos = useLoja(s => s.grupos);
  const local = h?.conversaId === bot.id ? "na conversa com você" : grupos.find(g => g.id === h?.conversaId)?.nome;
  const titulo = {
    perfil: "Sobre você", referencia: "Adicionar referência", memoria: m ? "Editar memória" : "Adicionar memória",
    habilidade: h ? "Editar habilidade" : "Ensinar uma tarefa", ver: "Como fazer", apagar: "Esquecer este item?",
  }[e.tipo];

  async function salvar() {
    if (ocupado) return;
    setOcupado(true);
    setErro("");
    const s = useLoja.getState();
    const dados = { nome: nome.trim(), descricao: descricao.trim(), conteudo: texto.trim() };
    try {
      switch (e.tipo) {
        case "perfil": await s.editarPerfil(bot.id, e.texto, texto.trim()); break;
        case "memoria": await (m ? s.editarMemoria(m, { texto: texto.trim() }) : s.adicionarMemoria(bot.id, texto.trim())); break;
        case "habilidade": await (h ? s.editarGuia(h, dados) : s.adicionarHabilidade(bot.id, dados)); break;
        case "referencia": await s.adicionarReferencia(bot.id, { nome: nome.trim(), tipo, valor: texto.trim() }); break;
        case "apagar": await e.fazer(); break;
        case "ver": {
          const pedido = "Teste a habilidade “" + e.item.nome + "” com dados fictícios. Mostre os passos sem enviar ou alterar nada.";
          if (!s.modoExemplo) await api.enviarMensagem(bot.id, { texto: pedido });
          await s.selecionarConversa(bot.id);
          if (s.modoExemplo) await s.enviarMensagem(pedido, bot.id);
          return;
        }
      }
      fechar();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não consegui salvar. Tente de novo.");
    } finally { setOcupado(false); }
  }

  const comNome = e.tipo === "habilidade" || e.tipo === "referencia";
  const ver = e.tipo === "ver";
  const apagar = e.tipo === "apagar";
  const incompleto = !ver && !apagar && ((comNome && !nome.trim()) || (e.tipo !== "perfil" && !texto.trim()));
  return <Modal aberto aoMudarAberto={aberto => { if (!aberto && !ocupado) fechar(); }} className="tb-saber__modal" titulo={titulo}>
    <form className="tb-saber__form" onSubmit={ev => { ev.preventDefault(); void salvar(); }}>
      <div className="tb-saber__campos rolavel">
        {e.tipo === "ver" ? <>
          <div>
            <h2>{nome}</h2>
            <p>{descricao}</p>
          </div>
          <Passos texto={texto} />
          <small>{local ? "Último uso " + (local.startsWith("na ") ? local : "em " + local) : h?.usos ? "Usada anteriormente" : "Ainda não foi usada"}</small>
        </> : e.tipo === "apagar" ? <p>{e.nome}</p> : <>
          {comNome && <label>Nome<Campo data-foco value={nome} onChange={ev => setNome(ev.target.value)} /></label>}
          {e.tipo === "habilidade" && <label>Quando usar<Campo value={descricao} onChange={ev => setDescricao(ev.target.value)} /></label>}
          {e.tipo === "referencia" && <Selecao valor={tipo} rotulo="Tipo de referência" aoMudar={v => setTipo(v === "link" ? "link" : "texto")}
            opcoes={[{ valor: "texto", rotulo: "Texto" }, { valor: "link", rotulo: "Link" }]} />}
          <label>{e.tipo === "perfil" ? "Suas preferências neste espaço" : e.tipo === "habilidade" ? "Passos, um por linha" :
            e.tipo === "referencia" ? (tipo === "link" ? "Endereço" : "Texto") : "O que devo lembrar?"}
            <AreaTexto data-foco={comNome ? undefined : true} maxLength={e.tipo === "perfil" ? 800 : undefined} rows={5}
              value={texto} onChange={ev => setTexto(ev.target.value)} />
          </label>
        </>}
      </div>
      <div role="alert" className="tb-saber__erro">{erro}</div>
      <div className="tb-saber__rodape">
        <Botao variante="fantasma" disabled={ocupado} onClick={fechar}>{ver ? "Fechar" : "Cancelar"}</Botao>
        <Botao type="submit" disabled={ocupado || incompleto} aria-busy={ocupado} icone={ver ? <Play size={14} /> : undefined}
          variante={apagar ? "perigo" : "primario"}>{ver ? "Testar agora" : apagar ? "Esquecer" : "Salvar"}</Botao>
      </div>
    </form>
  </Modal>;
}
