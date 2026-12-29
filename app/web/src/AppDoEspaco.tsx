import { useEffect, useState } from "react";
import { ProvedorDicas } from "@/componentes/Dica";
import { NotificacaoFlutuante } from "@/componentes/NotificacaoFlutuante";
import { acompanharAvisos, consumirAtalho } from "@/estado/avisos";
import { useConta } from "@/estado/conta";
import { useLoja } from "@/estado/loja";
import { conversaDoEndereco } from "@/estado/rota";
import { JANELA_SOLO } from "@/estado/util";
import { principalDoBot } from "@/telas/conversa/Abas.logica";
import { useAlturaVisivel } from "@/telas/conversa/useAlturaVisivel";
import { useEnderecoDaConversa } from "@/telas/conversa/useEndereco";
import { usePaginaParaVoce } from "@/estado/paravoce";
import { PaginaParaVoce } from "@/telas/paravoce/PaginaParaVoce";
import { PaginaSkills } from "@/telas/skills/PaginaSkills";
import { useNaPaginaSkills } from "@/estado/skills";
import { BarraLateral } from "@/telas/BarraLateral";
import { Conversa } from "@/telas/conversa/Conversa";
import { ModalAtalhos } from "@/telas/ModalAtalhos";
import { ModalConectores } from "@/telas/ModalConectores";
import { ModalConfiguracoes } from "@/telas/ModalConfiguracoes";
import { NoCelular } from "@/telas/celular/NoCelular";
import { ModalCriarBot } from "@/telas/ModalCriarBot";
import { ModalCriarGrupo } from "@/telas/ModalCriarGrupo";
import { ModalModelos } from "@/telas/ModalModelos";
import { ModalRotina } from "@/telas/ModalRotina";
import { ModalSubstituirPrincipal } from "@/telas/ModalSubstituirPrincipal";
import { PaginaBot } from "@/telas/PaginaBot";
import { PainelDireito } from "@/telas/PainelDireito";
import { PaletaBusca } from "@/telas/PaletaBusca";
import { PainelComputador } from "@/telas/computador/PainelComputador";
import { VisorPagina } from "@/telas/VisorPagina";
import { SemServidor } from "@/telas/entrada/SemServidor";
import "./App.css";

/** O app de um espaço só. Quem troca de espaço desmonta este e monta outro. */
export function AppDoEspaco({ espacoId }: { espacoId: string }) {
  const carregando = useLoja((s) => s.carregando);
  const paginaBotAbertaId = useLoja((s) => s.paginaBotAbertaId);
  const itemVisorAbertoId = useLoja((s) => s.itemVisorAbertoId);
  const semServidor = useLoja((s) => s.semServidor);
  const conectadoWs = useLoja((s) => s.conectadoWs);
  const iniciar = useLoja((s) => s.iniciar);
  const ciclarLateral = useLoja((s) => s.ciclarLateral);

  useEffect(() => {
    abrirNaConversaDoEndereco();
    void iniciar();
  }, [iniciar]);
  const paraVoce = usePaginaParaVoce(espacoId);
  const skills = useNaPaginaSkills();
  useEnderecoDaConversa(espacoId);
  useAlturaVisivel();
  // O servidor só manda aviso para fora do app quando a pessoa não está olhando a conversa.
  const conversaVisivel = useLoja((s) => (s.modalConfiguracoes || s.itemVisorAbertoId || s.paginaBotAbertaId ? null : s.conversaAtivaId));
  useEffect(() => {
    if (carregando) return;
    const aba = consumirAtalho();
    if (aba) useLoja.setState({ modalConfiguracoes: aba });
    return acompanharAvisos(espacoId, conversaVisivel);
  }, [carregando, espacoId, conversaVisivel]);
  useAvisoDeChegada();

  // Queda rápida (reinício do servidor) não merece alarme: só avisa se passar de 1,5 s.
  const [mostrarQueda, setMostrarQueda] = useState(false);
  useEffect(() => {
    if (conectadoWs || carregando || semServidor) {
      setMostrarQueda(false);
      return;
    }
    const t = window.setTimeout(() => setMostrarQueda(true), 1500);
    return () => window.clearTimeout(t);
  }, [conectadoWs, carregando, semServidor]);

  // Voltou para a janela com mensagem nova na conversa aberta: conta como lida.
  useEffect(() => {
    const aoVoltar = () => {
      if (document.hidden) return;
      const s = useLoja.getState();
      const id = s.conversaAtivaId;
      if (!id || s.modoExemplo) return;
      // Do bot conta só a principal: o total dele junta as das outras conversas.
      const bot = s.bots.find((b) => b.id === id);
      const naoLidas = s.conversas.find((c) => c.id === id)?.naoLidas ?? (bot ? principalDoBot(bot).naoLidas : s.grupos.find((g) => g.id === id)?.naoLidas ?? 0);
      if (naoLidas > 0) void s.selecionarConversa(id);
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => document.removeEventListener("visibilitychange", aoVoltar);
  }, []);

  // Atalhos globais de teclado
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        useLoja.setState((s) => ({ modalBusca: !s.modalBusca }));
      } else if ((mod || e.altKey) && !e.shiftKey && e.key.toLowerCase() === "n") {
        // Em aba comum o navegador fica com o Ctrl+N; o Alt+N funciona nos dois casos.
        e.preventDefault();
        useLoja.setState({ modalCriarBot: true });
      } else if (mod && e.key === ",") {
        e.preventDefault();
        useLoja.setState({ modalConfiguracoes: "geral" });
      } else if (mod && e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        const atual = useLoja.getState().painelDireitoAberto;
        useLoja.getState().definirPainelDireito(!atual);
      } else if (mod && e.key === "\\") {
        e.preventDefault();
        ciclarLateral();
      } else if (e.key === "Escape" && !e.defaultPrevented) {
        // Menu ou janela que já usou o Esc não fecha também o que está atrás.
        const s = useLoja.getState();
        if (s.itemVisorAbertoId) s.abrirVisorItem(null);
        else if (s.paginaBotAbertaId) s.abrirPaginaBot(null);
        else if (s.menuMovelAberto) useLoja.setState({ menuMovelAberto: false });
      }
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [ciclarLateral]);

  if (carregando) {
    return (
      <div className="tb-carregando-inicial" role="status">
        <span className="tb-carregando-ponto" />
        <span className="sr-only">Abrindo o Timobot</span>
      </div>
    );
  }

  if (semServidor) {
    return <SemServidor />;
  }

  return (
    <ProvedorDicas>
      <div className="tb-app">
        {mostrarQueda && (
          <div className="tb-queda" role="status">
            Sem conexão com o Timobot. Tentando de novo…
          </div>
        )}
        {!JANELA_SOLO && <BarraLateral />}

        <main className="tb-principal">
          {skills ? <PaginaSkills key={espacoId} /> : <>
          {paraVoce ? <PaginaParaVoce /> : itemVisorAbertoId ? (
            <VisorPagina />
          ) : paginaBotAbertaId ? (
            <PaginaBot />
          ) : (
            <>
              <Conversa />
              <PainelDireito />
            </>
          )}
          </>}
        </main>

        <ModalCriarBot />
        <ModalCriarGrupo />
        <ModalConfiguracoes />
        <NoCelular />
        <PaletaBusca />
        <ModalConectores />
        <ModalModelos />
        <ModalRotina />
        <ModalAtalhos />
        <ModalSubstituirPrincipal />
        <PainelComputador />
        <NotificacaoFlutuante />
      </div>
    </ProvedorDicas>
  );
}

/** Conversa que o endereço pede. A loja abre na última lembrada, e a do endereço é a mais recente de todas. */
function abrirNaConversaDoEndereco() {
  const pedida = conversaDoEndereco();
  if (!pedida) return;
  try {
    localStorage.setItem("timobot.ultimaConversa", pedida);
  } catch {
    // Sem armazenamento, `useEnderecoDaConversa` abre a conversa logo depois de carregar.
  }
}

/** Por que a pessoa veio parar neste espaço, quando não foi ela que escolheu. */
function useAvisoDeChegada() {
  const aviso = useConta((s) => s.aviso);
  const carregando = useLoja((s) => s.carregando);
  useEffect(() => {
    if (!aviso || carregando) return;
    useLoja.getState().notificar("Você está em outro espaço", aviso);
    useConta.getState().dispensarAviso();
  }, [aviso, carregando]);
}
