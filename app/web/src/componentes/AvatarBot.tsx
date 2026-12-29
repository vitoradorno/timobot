import { Star } from "lucide-react";
import { Avatar } from "@/avatar/Avatar";
import type { Humor } from "@/avatar/boneco";
import { useLoja } from "@/estado/loja";
import { corHexBot, formaSegura } from "@/estado/util";
import "./AvatarBot.css";

interface Props {
  forma: string;
  cor: string;
  tamanho: number;
  humor?: Humor;
  reage?: boolean;
  anel?: "nenhum" | "leve" | "forte";
  aoNascer?: boolean;
  seloPrincipal?: boolean;
  pontoNaoLida?: boolean;
  fundoRecorte?: string;
}

export function AvatarBot({
  forma,
  cor,
  tamanho,
  humor = "descanso",
  reage = true,
  anel = "nenhum",
  aoNascer = false,
  seloPrincipal = false,
  pontoNaoLida = false,
  fundoRecorte = "var(--fundo-lateral)",
}: Props) {
  const tema = useLoja((s) => s.preferencias.tema);
  const escuro =
    tema === "escuro" ||
    (tema === "sistema" && typeof document !== "undefined" && document.documentElement.dataset.tema === "escuro");
  const ehPreto = cor === "preto" || cor === "#0a0a0a" || cor === "#000000";
  const corEfetiva = escuro && ehPreto ? "#f2f2f2" : corHexBot(cor);
  const corOlho = escuro && ehPreto ? "#121212" : "#ffffff";

  const tamanhoSelo = tamanho >= 48 ? 19 : 14;

  return (
    <span className="tb-avatar-bot" style={{ width: tamanho, height: tamanho }}>
      <Avatar
        forma={formaSegura(forma)}
        cor={corEfetiva}
        corOlho={corOlho}
        humor={humor}
        tamanho={tamanho}
        reage={reage}
        anel={anel}
        aoNascer={aoNascer}
      />
      {pontoNaoLida ? (
        <span
          className="tb-avatar-bot__nao-lida"
          style={{ borderColor: fundoRecorte }}
          aria-label="Mensagem não lida"
        />
      ) : seloPrincipal ? (
        <span
          className="tb-avatar-bot__selo"
          style={{ width: tamanhoSelo, height: tamanhoSelo, borderColor: fundoRecorte }}
          title="Bot principal"
        >
          <Star size={Math.round(tamanhoSelo * 0.56)} fill="#ffffff" color="#ffffff" strokeWidth={1.8} />
        </span>
      ) : null}
    </span>
  );
}
