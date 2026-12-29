import { SkillsDoBot } from "./bot/SkillsDoBot";
import { useEffect, useState } from "react";
import { ArrowLeft, LockKeyhole, Users } from "lucide-react";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { MenuCompartilhar } from "@/componentes/MenuCompartilhar";
import { Segmentado } from "@/componentes/Segmentado";
import { useEspacoAberto } from "@/estado/conta";
import { useLoja } from "@/estado/loja";
import { Ajustes } from "./bot/Ajustes";
import { Saber } from "./bot/Saber";
import "./PaginaBot.css";

export function PaginaBot() {
  const id = useLoja(s => s.paginaBotAbertaId);
  const bot = useLoja(s => s.bots.find(b => b.id === id));
  const aba = useLoja(s => s.abaPaginaBot);
  const [destaque] = useState(() => useLoja.getState().revisaoEmDestaque);
  const [skills, mostrarSkills] = useState(false);
  const [historico, mudar] = useState(!!destaque);
  const espaco = useEspacoAberto();
  const exemplo = useLoja(s => s.modoExemplo);
  const carregando = useLoja(s => !!id && !!s.carregandoConhecimento[id] && !s.memoriasPorBot[id]);
  const erro = useLoja(s => !!id && !!s.erroConhecimento[id]);
  const pendente = useLoja(s => !!id && s.revisoesPorBot[id]?.some(r => r.pendente));
  useEffect(() => {
    useLoja.setState({ revisaoEmDestaque: null });
    // O Escape que o Radix consumiu já fechou a janela. Não deve fechar também a página.
    function respeitarJanela(e: KeyboardEvent) {
      if (e.key === "Escape" && (e.defaultPrevented ||
        (e.target instanceof Element && e.target.closest('[role="dialog"],[role="menu"],[role="listbox"]')))) e.stopPropagation();
    }
    document.addEventListener("keydown", respeitarJanela);
    return () => document.removeEventListener("keydown", respeitarJanela);
  }, []);
  if (!bot) return null;
  const time = espaco?.tipo === "time" || exemplo;
  const valor = aba === "configuracoes" ? aba : skills ? "skills" : historico ? "historico" : "conhecimento";
  return <section className="tb-pagina-bot rolavel" aria-label={"Página de " + bot.nome}>
    <div className="tb-saber">
      <div className="tb-saber__linha">
        <Botao variante="fantasma" icone={<ArrowLeft size={16} />} onClick={() => useLoja.getState().abrirPaginaBot(null)}>Conversa</Botao>
        <MenuCompartilhar bot={bot} />
      </div>
      <header className="tb-saber__identidade">
        <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={64}
          humor={erro ? "triste" : carregando ? "preparando" : pendente ? "esperando" : bot.aprende ? "atento" : "descanso"} />
        <div>
          <h1>{bot.nome}</h1>
          <small>{time ? <Users size={14} /> : <LockKeyhole size={14} />}{time ? "Compartilhado com o time" : "Só você tem acesso"}</small>
        </div>
      </header>
      <div className="tb-saber__abas" onKeyDown={e => {
        if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
        const botoes = Array.from(e.currentTarget.querySelectorAll("button"));
        const pos = botoes.indexOf(e.target as HTMLButtonElement);
        const botao = botoes[(pos + (e.key === "ArrowRight" ? 1 : -1) + botoes.length) % botoes.length];
        botao.focus();
        botao.click();
      }}>
        <Segmentado valor={valor} aoMudar={v => {
          mostrarSkills(v === "skills");
          mudar(v === "historico");
          useLoja.setState({ abaPaginaBot: v === "configuracoes" ? v : "conhecimento" });
        }} opcoes={[
          { valor: "conhecimento", rotulo: "O que sei" },
          { valor: "skills", rotulo: "Skills" },
          { valor: "historico", rotulo: "O que aprendi" },
          { valor: "configuracoes", rotulo: "Ajustes" },
        ]} />
      </div>
      <div key={bot.id + valor} className="tb-saber__conteudo" role="tabpanel">
        {aba === "configuracoes" ? <Ajustes bot={bot} admin={espaco?.papel !== "membro"} /> :
          skills ? <SkillsDoBot id={bot.id} exemplo={exemplo} /> : <Saber bot={bot} time={time} historico={historico} destaque={destaque} />}
      </div>
    </div>
  </section>;
}
