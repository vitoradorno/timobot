import { ChevronsUpDown } from "lucide-react";
import { useConta, useEspacoAberto } from "@/estado/conta";
import { AvatarPessoa } from "./AvatarPessoa";
import { MenuDeEspacos } from "./MenuDeEspacos";
import "./BlocoDaPessoa.css";

/** Pé da lateral: quem está usando e em qual espaço. `compacto` é a lateral encolhida, só com o círculo. */
export function BlocoDaPessoa({ compacto = false }: { compacto?: boolean }) {
  const conta = useConta((s) => s.inicio?.conta ?? null);
  const espaco = useEspacoAberto();
  const outrosChamam = useConta((s) => s.inicio?.espacos.some((e) => e.id !== s.espacoAbertoId && e.naoLidas > 0) ?? false);
  if (!conta) return null;

  const rotulo = `${conta.nome}, em ${espaco?.nome ?? "nenhum espaço"}.${outrosChamam ? " Há mensagens não lidas em outro espaço." : ""} Abrir menu`;
  return (
    <MenuDeEspacos
      gatilho={
        <button type="button" className={`tb-bloco ${compacto ? "tb-bloco--compacto" : ""}`} aria-label={rotulo}>
          <span className="tb-bloco__rosto">
            <AvatarPessoa pessoa={conta} tamanho={34} />
            {outrosChamam && <i className="tb-bloco__sinal" />}
          </span>
          {!compacto && (
            <>
              <span className="tb-bloco__textos">
                <span title={conta.nome}>{conta.nome}</span>
                <small title={espaco?.nome}>{espaco?.nome}</small>
              </span>
              <ChevronsUpDown size={15} strokeWidth={1.7} className="tb-bloco__setas" />
            </>
          )}
        </button>
      }
    />
  );
}
