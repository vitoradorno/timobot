import { Fragment } from "react";
import { BarChart3, Bookmark, Clock, Info, LayoutGrid, type LucideIcon, Monitor, ShieldCheck, Sparkles } from "lucide-react";
import type { Mensagem } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { useComputador } from "@/estado/computador";
import { useLoja } from "@/estado/loja";

const ICONE_DO_EVENTO: Record<string, LucideIcon> = {
  rotina: Clock,
  memoria: Bookmark,
  habilidade: Sparkles,
  regra: ShieldCheck,
  pagina: BarChart3,
  conector: LayoutGrid,
  computador: Monitor,
};

/** Linha discreta no centro: "Rotinas criadas ⏱ a e ⏱ b". Cada item abre o que ele representa. */
export function LinhaDeEvento({ msg }: { msg: Mensagem }) {
  const bots = useLoja((s) => s.bots);
  const abrirPaginaBot = useLoja((s) => s.abrirPaginaBot);
  const abrirVisorItem = useLoja((s) => s.abrirVisorItem);
  const selecionarConversa = useLoja((s) => s.selecionarConversa);
  if (!msg.evento) return null;
  const itens = msg.evento.itens;

  const aoAbrir = (icone: string, id?: string): (() => void) | null => {
    if (icone === "memoria" && id?.startsWith("rev_") && msg.botId) {
      const botId = msg.botId;
      return () => {
        const loja = useLoja.getState();
        void loja.decidirRevisao(botId, id, "desfazer").catch((erro: unknown) =>
          loja.notificar("Não consegui desfazer", erro instanceof Error ? erro.message : "Abra o histórico e tente de novo."));
      };
    }
    if (icone === "rotina" && id) return () => useLoja.setState({ rotinaAbertaId: id });
    if (icone === "pagina" && id) return () => abrirVisorItem(id);
    if (icone === "computador" && id) return () => useComputador.getState().abrirVisor(id);
    if (icone === "bot" && id) return bots.some((b) => b.id === id) ? () => void selecionarConversa(id) : null;
    if ((icone === "memoria" || icone === "habilidade" || icone === "regra") && msg.botId) {
      const botId = msg.botId;
      return () => abrirPaginaBot(botId, "conhecimento");
    }
    return null;
  };

  return (
    <div className="tb-evento-linha">
      <span>{msg.evento.texto}</span>
      {itens.map((it, i) => {
        const abrir = aoAbrir(it.icone, it.id);
        const bot = it.icone === "bot" ? bots.find((b) => b.id === it.id) : undefined;
        const Icone = ICONE_DO_EVENTO[it.icone] ?? Info;
        const miolo = (
          <>
            {bot ? <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={14} humor="descanso" reage={false} /> : <Icone size={12} />}
            <span className="tb-evento-linha__rotulo">{it.rotulo}</span>
          </>
        );
        return (
          <Fragment key={`${it.id ?? it.rotulo}-${i}`}>
            {i > 0 && <span className="tb-evento-linha__e">{i === itens.length - 1 ? "e" : ","}</span>}
            {abrir ? (
              <button type="button" className="tb-evento-linha__chip" onClick={abrir} title={it.rotulo}>
                {miolo}
              </button>
            ) : (
              <span className="tb-evento-linha__chip tb-evento-linha__chip--parado" title={it.rotulo}>
                {miolo}
              </span>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}
