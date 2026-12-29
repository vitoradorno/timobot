import { Users } from "lucide-react";
import { useLoja } from "@/estado/loja";
import { AvatarBot } from "./AvatarBot";
import "./AvatarGrupo.css";

interface Props {
  membros: string[];
  tamanho: number;
  pontoNaoLida?: boolean;
  fundoRecorte?: string;
}

/** Os dois primeiros bots do grupo, um na frente do outro. */
export function AvatarGrupo({ membros, tamanho, pontoNaoLida = false, fundoRecorte = "var(--fundo-lateral)" }: Props) {
  const bots = useLoja((s) => s.bots);
  const dupla = membros.map((id) => bots.find((b) => b.id === id)).filter((b) => b !== undefined).slice(0, 2);
  const lado = Math.round(tamanho * 0.66);

  return (
    <span className="tb-avatar-grupo" style={{ width: tamanho, height: tamanho }}>
      {dupla.length === 0 ? (
        <Users size={Math.round(tamanho * 0.56)} strokeWidth={1.7} />
      ) : (
        dupla.map((b, i) => (
          <span key={b.id} className="tb-avatar-grupo__membro" style={{ background: fundoRecorte }}>
            <AvatarBot
              forma={b.forma}
              cor={b.cor}
              tamanho={lado}
              humor={b.estado === "trabalhando" ? "trabalhando" : "descanso"}
              reage={i === 0}
            />
          </span>
        ))
      )}
      {pontoNaoLida && (
        <span className="tb-avatar-bot__nao-lida" style={{ borderColor: fundoRecorte }} aria-label="Mensagem não lida" />
      )}
    </span>
  );
}
