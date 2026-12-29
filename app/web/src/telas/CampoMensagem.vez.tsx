import { useMemo } from "react";
import type { Grupo } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { useLoja } from "@/estado/loja";
import { emLista } from "@/estado/util";
import { vezNoGrupo } from "./CampoMensagem.logica";

/** No grupo os bots falam um de cada vez: quem está respondendo e quem vem depois, na ordem. */
export function VezNoGrupo({ grupo }: { grupo: Grupo }) {
  const bots = useLoja((s) => s.bots);
  const mensagens = useLoja((s) => s.mensagensPorConversa[grupo.id]);
  const vez = useMemo(() => {
    const ocupados = new Set(bots.filter((b) => b.estado === "trabalhando" || b.estado === "preparando").map((b) => b.id));
    const membros = bots.filter((b) => grupo.membros.includes(b.id));
    return vezNoGrupo(grupo, membros, mensagens ?? [], ocupados);
  }, [bots, mensagens, grupo]);

  if (!vez || vez.depois.length === 0) return null;
  const nome = (id: string) => bots.find((b) => b.id === id)?.nome ?? "Bot";

  return (
    <div className="tb-vez" role="status" aria-live="polite">
      <span className="tb-vez__fila" aria-hidden="true">
        {[vez.agora, ...vez.depois].slice(0, 5).map((id, i) => {
          const b = bots.find((x) => x.id === id);
          return b ? (
            <span key={id} className={i === 0 ? "tb-vez__agora" : "tb-vez__depois"}>
              <AvatarBot forma={b.forma} cor={b.cor} tamanho={20} humor={i === 0 ? "trabalhando" : "descanso"} reage={false} />
            </span>
          ) : null;
        })}
      </span>
      <span className="tb-vez__texto">
        <strong>{nome(vez.agora)}</strong> responde agora. Depois: {emLista(vez.depois.map(nome))}.
      </span>
    </div>
  );
}
