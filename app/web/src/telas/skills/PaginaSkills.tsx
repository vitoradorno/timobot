import { useEffect, useLayoutEffect, useState } from "react";
import { ChevronLeft, PanelLeft, Plus, Search, ChevronDown } from "lucide-react";
import type { Skill, SkillAberta } from "@comum/skills";
import { useLoja } from "@/estado/loja";
import { aoEvento, comCorpo, pedirNoEspacoAtual as pedir } from "@/estado/api";
import { skillsDeExemplo } from "@/estado/skillsDeExemplo";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Menu } from "@/componentes/Menu";
import { Chave } from "@/componentes/Chave";
import { Campo } from "@/componentes/Campo";
import { Cartao } from "@/componentes/Cartao";
import { Dica } from "@/componentes/Dica";
import { Janela } from "./Janela";
import "./skills.css";

const filtros = { todas:"Todas", voce:"Criadas por você", bot:"Criadas pelos bots", importada:"Importadas" };
type Pronta = Pick<Skill,"nome"|"apelido"|"descricao">;
const normal = (v:string) => v.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();

export function PaginaSkills() {
  const bots = useLoja(s => s.bots);
  const exemplo = useLoja(s => s.modoExemplo);
  const oculta = useLoja(s => s.preferencias.lateral === "oculta");
  const [lista, listar] = useState<Skill[]>();
  const [prontas, sugerir] = useState<Pronta[]>([]);
  const [filtro, filtrar] = useState<keyof typeof filtros>("todas");
  const [termo, buscar] = useState("");
  const [limite, mostrar] = useState(24);
  const [janela, abrir] = useState<SkillAberta | "nova" | null>(null);
  const [erro, avisar] = useState("");
  const [vez, atualizar] = useState(0);
  const [ocupada, ocupar] = useState(false);
  useLayoutEffect(() => {
    useLoja.setState({ conversaAtivaId:null, itemVisorAbertoId:null, paginaBotAbertaId:null, mensagemAlvo:null, menuMovelAberto:false });
  },[]);
  useEffect(() => {
    if (exemplo) {
      listar(skillsDeExemplo("aa").map(h => ({ ...h, origem:"voce", botId:null, todos:false, soManual:false, fonte:null,
        arquivos:0, usos:0, usadaEm:null, criadaEm:"", atualizadaEm:null, bots:bots.filter(b => skillsDeExemplo(b.id).some(v => v.id === h.id)).map(b => b.id) })));
      return;
    }
    let ativa = true;
    void pedir<Skill[]>("/skills").then(async l => {
      if (!ativa) return;
      listar(l);
      {
        const sugestoes = await pedir<Pronta[]>("/skills/prontas");
        if (ativa) sugerir(sugestoes.filter(p => !l.some(h => h.apelido === p.apelido)));
      }
    }).catch(e => { if (ativa) avisar(e.message); });
    const parar = aoEvento(e => { if (e.tipo === "skills" || e.tipo === "ola" || e.tipo === "conhecimento") atualizar(n => n+1); });
    return () => { ativa = false; parar(); };
  },[vez,exemplo,bots]);
  async function agir(fn: () => Promise<unknown>) {
    ocupar(true); avisar("");
    try { await fn(); atualizar(n => n+1); }
    catch(e) { avisar((e as Error).message); }
    finally { ocupar(false); }
  }
  const encontrados = lista?.filter(h => (filtro === "todas" || h.origem === filtro) &&
    normal([h.nome,h.apelido,h.descricao].join(" ")).includes(normal(termo.trim())));
  const sugestoes = <div className="tb-sk__grade">{prontas.map(h => <Cartao espacado key={h.apelido}>
        <strong>{h.nome}</strong><p>{h.descricao}</p>
        <Botao tamanho="sm" disabled={ocupada} aria-label={"Adicionar " + h.nome} onClick={() => void agir(() => pedir("/skills/prontas/" + h.apelido,{ method:"POST" }))}>Adicionar</Botao>
      </Cartao>)}</div>;
  return <div className="tb-pv rolavel tb-sk"><div className="tb-pv__coluna">
    <header className="tb-pv__topo">
      <span className="tb-pv__voltar"><Dica texto="Voltar para a lista"><BotaoIcone rotulo="Voltar para a lista" onClick={() => useLoja.setState({ menuMovelAberto:true })}><ChevronLeft size={20}/></BotaoIcone></Dica></span>
      {oculta && <span className="tb-pv__abrir"><Dica texto="Abrir barra lateral"><BotaoIcone rotulo="Abrir barra lateral" onClick={useLoja.getState().ciclarLateral}><PanelLeft size={18}/></BotaoIcone></Dica></span>}
      <h1>Skills</h1>
      {!exemplo && <Botao variante="primario" icone={<Plus size={16}/>} onClick={() => abrir("nova")}>Nova skill</Botao>}
    </header>
    <p>Um passo a passo que ensina o bot a fazer algo do seu jeito.</p>
    {erro && <div role="alert" className="tb-pv__erro">{erro} <Botao onClick={() => { avisar(""); atualizar(n => n+1); }}>Tentar de novo</Botao></div>}
    {!lista && !erro && <div role="status">Carregando skills…</div>}
    {lista && !lista.length && <section className="tb-sk__prontas"><h2>Experimente uma destas</h2>
      <p>Adicione para todos os bots. Depois, escolha quem vai usar.</p>{sugestoes}</section>}
    {!!lista?.length && <>
      <div className="tb-sk__filtros"><Campo pilula aria-label="Buscar skills" placeholder="Buscar skills" iconeEsquerda={<Search size={16}/>} value={termo} onChange={e => { buscar(e.target.value); mostrar(24); }}/>
        <Menu alinhar="end" gatilho={<Botao variante="fantasma" iconeFim={<ChevronDown size={14}/>}>{filtros[filtro]}</Botao>}
          itens={(Object.keys(filtros) as (keyof typeof filtros)[]).map(k => ({ rotulo:filtros[k], marcado:k === filtro, aoClicar:() => { filtrar(k); mostrar(24); } }))}/>
      </div>
      {!encontrados?.length && <p>Nenhuma skill encontrada. Tente outro nome ou filtro.</p>}
      <div className="tb-sk__grade">{encontrados?.slice(0,limite).map(h => {
        const ligados = bots.filter(b => h.bots.includes(b.id));
        return <Cartao espacado key={h.id}>
          <button className="tb-sk__abrir" onClick={() => void agir(async () => abrir(exemplo ? { ...h, conteudo:h.descricao, apoio:[] } : await pedir<SkillAberta>("/skills/" + h.id)))}>
            <strong>{h.nome}</strong><p>{h.descricao}</p>
            <small>/{h.apelido}{h.origem === "bot" ? " · Criada pelo bot" : h.origem === "importada" ? " · Importada" : ""}</small>
          </button>
          <div className="tb-sk__pe">
            {!ligados.length && <small>{h.todos && !bots.length ? "Todos os bots" : "Desligada"}</small>}
            {ligados.slice(0,5).map(b => <Dica key={b.id} texto={b.nome}><span aria-label={b.nome}><AvatarBot forma={b.forma} cor={b.cor} tamanho={24}/></span></Dica>)}
            {ligados.length > 5 && <small>+{ligados.length-5}</small>}
            {!exemplo && <Chave desabilitada={ocupada} rotulo={"Ligar em todos os bots: " + h.nome} ligada={h.todos && ligados.length === bots.length}
              aoMudar={todos => void agir(() => pedir("/skills/" + h.id,comCorpo("PATCH",{ todos, antes:h.atualizadaEm })))}/>}
          </div>
        </Cartao>;
      })}</div>
      {(encontrados?.length ?? 0) > limite && <Botao onClick={() => mostrar(limite+24)}>Mostrar mais</Botao>}
    </>}
    {!!lista?.length && !!prontas.length && <section className="tb-sk__prontas"><h2>Prontas para usar</h2>
      <p>Adicione para todos os bots. Depois, escolha quem vai usar.</p>{sugestoes}</section>}
    {janela && <Janela inicial={janela} exemplo={exemplo} fechar={() => { abrir(null); atualizar(n => n+1); }}/>}
  </div></div>;
}
