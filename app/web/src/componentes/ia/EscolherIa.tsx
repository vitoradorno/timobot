import { useRef, useState } from "react";
import { Popover } from "radix-ui";
import { ChevronDown } from "lucide-react";
import type { Esforco, EstadoMotor } from "@comum/tipos";
import { Botao } from "@/componentes/Botao";
import { ListaDeModelos } from "./ListaDeModelos";
import { degrausDeEsforco, fonteDaEscolha, NOMES_DE_ESFORCO, nomeDaEscolha, type EscolhaDeIa, type Fonte } from "./regras";
import "./EscolherIa.css";

interface Props {
  /** `null` enquanto carrega */
  fontes: Fonte[] | null;
  motores: EstadoMotor[];
  valor: EscolhaDeIa & { esforco: Esforco | null };
  /** existe quando dá para seguir o espaço: qual é a IA dele e se é ela que está valendo */
  espaco?: { escolha: EscolhaDeIa; seguindo: boolean };
  /** `null` é voltar para o automático */
  aoEscolher: (e: EscolhaDeIa | null) => void;
  /** sem isto, escolhe só o modelo */
  aoMudarEsforco?: (e: Esforco) => void;
  rotulo: string;
  /** quem pode ligar uma IA nova sai daqui direto para lá */
  aoLigarOutra?: () => void;
  desabilitado?: boolean;
}

/** IA, modelo e esforço num lugar só. Não sabe de onde vêm os dados: serve no app e nas boas-vindas. */
export function EscolherIa({ fontes, motores, valor, espaco, aoEscolher, aoMudarEsforco, rotulo, aoLigarOutra, desabilitado }: Props) {
  const [aberto, setAberto] = useState(false);
  const painel = useRef<HTMLDivElement>(null);
  const usaveis = (fontes ?? []).filter((f) => f.estado === "pronta" || f.estado === "acabou");
  const fonte = fontes ? fonteDaEscolha(valor, fontes) : null;
  const motor = motores.find((m) => m.id === valor.motor);
  const nome = fontes ? nomeDaEscolha(valor, fontes, motores) : "";
  const seguindo = !!espaco?.seguindo;
  const problema = !!fontes && motor?.id !== "simulado" && (!fonte || !["pronta", "acabou"].includes(fonte.estado));

  return (
    <Popover.Root open={aberto} onOpenChange={setAberto} modal>
      <Popover.Trigger
        className="tb-escolher-ia"
        disabled={desabilitado || !fontes}
        aria-label={fontes ? `${rotulo}: ${seguindo ? "automático, " : ""}${nome}${problema ? ", não está respondendo" : ""}` : `${rotulo}: carregando`}
      >
        {fontes ? (
          <span className="tb-escolher-ia__nome">
            {problema && <i className="tb-escolher-ia__alerta" />}
            {seguindo ? "Automático" : nome}
            {seguindo && <span>{nome}</span>}
          </span>
        ) : (
          <i className="tb-escolher-ia__osso" />
        )}
        <ChevronDown size={14} aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={painel}
          className="tb-escolher-ia__painel"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          aria-label={rotulo}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            painel.current?.querySelector<HTMLElement>("[data-foco]")?.focus({ preventScroll: true });
          }}
        >
          {usaveis.length === 0 ? (
            <div className="tb-escolher-ia__vazio">
              <p>Nenhuma IA pronta neste espaço.</p>
              {aoLigarOutra && (
                <Botao
                  data-foco
                  onClick={() => {
                    setAberto(false);
                    aoLigarOutra();
                  }}
                >
                  Ligar uma IA
                </Botao>
              )}
            </div>
          ) : (
            <ListaDeModelos
              rotulo={rotulo}
              fontes={usaveis}
              semTitulos={usaveis.length === 1 && !espaco}
              marcada={seguindo ? null : valor}
              automatico={espaco && { texto: `A IA do espaço: ${nomeDaEscolha(espaco.escolha, fontes ?? [], motores)}`, marcado: seguindo }}
              aoEscolher={(e) => {
                aoEscolher(e);
                setAberto(false);
              }}
            />
          )}
          {aoMudarEsforco && <Esforcos esforcos={motor?.esforcos ?? fonte?.esforcos ?? []} valor={valor.esforco} aoMudar={aoMudarEsforco} />}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function Esforcos({ esforcos, valor, aoMudar }: { esforcos: Esforco[]; valor: Esforco | null; aoMudar: (e: Esforco) => void }) {
  const degraus = degrausDeEsforco(esforcos, valor);
  if (degraus.length < 2) return null;
  return (
    <fieldset className="tb-escolher-ia__esforco">
      <legend>
        <span>Capricho</span>
        <span>Quanto mais, mais demora e mais gasta</span>
      </legend>
      <div style={{ gridTemplateColumns: `repeat(${degraus.length}, auto)` }}>
        {degraus.map((e) => (
          <label key={e}>
            <input type="radio" name="tb-esforco" className="sr-only" checked={valor === e} onChange={() => aoMudar(e)} />
            <span>{NOMES_DE_ESFORCO[e]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
