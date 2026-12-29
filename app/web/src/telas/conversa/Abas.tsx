/** A faixa de abas das conversas de um bot. Só aparece com duas ou mais; no celular quem lista é a folha de baixo. */
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Archive, ChevronDown, MoreHorizontal, Pin } from "lucide-react";
import type { Bot } from "@comum/tipos";
import { Menu, type ItemMenu } from "@/componentes/Menu";
import { MenuDeContexto } from "@/componentes/MenuDeContexto";
import { useLoja } from "@/estado/loja";
import { abasVisiveis, NOME_DO_SINAL, quantasCabem, sinalDa, type Aba } from "./Abas.logica";
import { Ponto } from "./Ponto";
import { CampoDeNome, useMenuDaConversa } from "./MenuDaConversa";
import "./Abas.css";

export const ID_DO_PAINEL = "tb-conversa-aberta";

export function Abas({ bot, abas, ativa }: { bot: Bot; abas: Aba[]; ativa: string }) {
  const faixa = useRef<HTMLDivElement>(null);
  const [limite, setLimite] = useState(5);
  const [renomeando, setRenomeando] = useState<string | null>(null);
  const { itens, dialogos } = useMenuDaConversa(setRenomeando);

  useLayoutEffect(() => {
    const el = faixa.current;
    if (!el) return;
    const medir = () => el.clientWidth && setLimite(quantasCabem(el.clientWidth));
    medir();
    const olho = new ResizeObserver(medir);
    olho.observe(el);
    return () => olho.disconnect();
  }, []);

  const visiveis = abasVisiveis(abas, ativa, limite);
  const resto = abas.filter((a) => !visiveis.includes(a));
  const abrir = (id: string) => void useLoja.getState().selecionarConversa(id);
  const focarAba = (id: string) => faixa.current?.querySelector<HTMLElement>(`[data-aba="${CSS.escape(id)}"]`)?.focus();

  // As setas só andam com o foco: trocar de conversa leva o foco para o campo, e isso fica para o Enter.
  const aoTeclar = (e: KeyboardEvent<HTMLDivElement>) => {
    const atual = (e.target as HTMLElement).dataset.aba;
    if (!atual) return;
    const i = visiveis.findIndex((a) => a.id === atual);
    const destinos: Record<string, number> = {
      ArrowRight: (i + 1) % visiveis.length,
      ArrowLeft: (i - 1 + visiveis.length) % visiveis.length,
      Home: 0,
      End: visiveis.length - 1,
    };
    if (e.key in destinos) {
      e.preventDefault();
      focarAba(visiveis[destinos[e.key]].id);
    } else if (e.key === "F2" && atual !== bot.id && !atual.startsWith("c_nova_")) {
      e.preventDefault();
      setRenomeando(atual);
    }
  };

  const escondidas: ItemMenu[] = resto.map((a) => {
    const sinal = sinalDa(a);
    return {
      rotulo: a.titulo,
      icone: <span className="tb-sinal-vaga">{sinal ? <Ponto aba={a} /> : a.fixada ? <Pin size={12} /> : null}</span>,
      direita: sinal ? <span className="tb-abas__situacao">{NOME_DO_SINAL[sinal]}</span> : undefined,
      aoClicar: () => abrir(a.id),
    };
  });
  const mais: ItemMenu[] = [
    ...escondidas,
    ...(escondidas.length ? [{ tipo: "divisor" as const }] : []),
    { rotulo: "Conversas arquivadas", icone: <Archive size={14} />, aoClicar: () => useLoja.setState({ arquivadasDe: bot.id }) },
  ];
  // O botão "Mais" também avisa quando quem espera está escondido.
  const urgente = resto.find((a) => sinalDa(a) === "esperando") ?? resto.find((a) => sinalDa(a) === "nao-lida") ?? resto.find((a) => sinalDa(a));

  return (
    <div className="tb-abas">
      <div ref={faixa} className="tb-abas__faixa">
        <div role="tablist" aria-label={`Conversas com ${bot.nome}`} className="tb-abas__lista" onKeyDown={aoTeclar}>
          {visiveis.map((aba) => {
            const aberta = aba.id === ativa;
            const classes = ["tb-aba", aberta ? "tb-aba--aberta" : "", aba.id === bot.id ? "tb-aba--principal" : ""];
            return (
              <MenuDeContexto key={aba.id} itens={itens(aba.id)}>
                <div role="presentation" className={classes.filter(Boolean).join(" ")}>
                  {renomeando === aba.id ? (
                    <CampoDeNome
                      id={aba.id}
                      titulo={aba.titulo}
                      aoFechar={(voltar) => {
                        setRenomeando(null);
                        if (voltar) window.setTimeout(() => focarAba(aba.id), 0);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      role="tab"
                      data-aba={aba.id}
                      aria-selected={aberta}
                      aria-controls={ID_DO_PAINEL}
                      tabIndex={aberta ? 0 : -1}
                      title={aba.titulo}
                      className="tb-aba__botao"
                      onClick={() => abrir(aba.id)}
                    >
                      {aba.fixada && <Pin size={11} className="tb-aba__pin" aria-label="Fixada" />}
                      <span className="tb-aba__titulo">{aba.titulo}</span>
                      <Ponto aba={aba} />
                    </button>
                  )}
                  {aberta && renomeando !== aba.id && (
                    <Menu
                      alinhar="start"
                      largura={220}
                      gatilho={
                        <button type="button" className="tb-aba__opcoes" aria-label="Opções desta conversa" title="Opções desta conversa">
                          <MoreHorizontal size={14} aria-hidden="true" />
                        </button>
                      }
                      itens={itens(aba.id)}
                    />
                  )}
                </div>
              </MenuDeContexto>
            );
          })}
        </div>
        <Menu
          alinhar="end"
          largura={240}
          topo={resto.length ? <div className="tb-abas__menu-topo">Mais conversas</div> : undefined}
          gatilho={
            <button type="button" className="tb-abas__mais">
              <span>Mais</span>
              {urgente ? <Ponto aba={urgente} /> : <ChevronDown size={13} aria-hidden="true" />}
            </button>
          }
          itens={mais}
        />
      </div>
      {dialogos}
    </div>
  );
}
