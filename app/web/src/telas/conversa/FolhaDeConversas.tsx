/** No celular, a lista das conversas do bot sobe de baixo, a partir do título. */
import { useState } from "react";
import { Dialog } from "radix-ui";
import { Archive, MoreHorizontal, PanelRight, Pin, SquarePen } from "lucide-react";
import type { Bot } from "@comum/tipos";
import { Menu } from "@/componentes/Menu";
import { useLoja } from "@/estado/loja";
import { NOME_DO_SINAL, sinalDa, type Aba } from "./Abas.logica";
import { Ponto } from "./Ponto";
import { CampoDeNome, useMenuDaConversa } from "./MenuDaConversa";
import "./Abas.css";
import "./Conversas.css";

export function FolhaDeConversas({ bot, abas, ativa, aoFechar }: { bot: Bot; abas: Aba[]; ativa: string; aoFechar: () => void }) {
  const [renomeando, setRenomeando] = useState<string | null>(null);
  const { itens, dialogos } = useMenuDaConversa(setRenomeando);
  const depois = (fazer: () => void) => () => {
    aoFechar();
    fazer();
  };

  return (
    <Dialog.Root open onOpenChange={(aberta) => !aberta && aoFechar()}>
      <Dialog.Portal>
        <Dialog.Overlay className="tb-folha-acoes__fundo" />
        <Dialog.Content
          className="tb-folha-acoes tb-folha-conversas"
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement | null)?.focus();
          }}
        >
          <Dialog.Title className="tb-folha-conversas__titulo">Conversas com {bot.nome}</Dialog.Title>
          <ul className="tb-folha-conversas__lista">
            {abas.map((aba) => {
              const sinal = sinalDa(aba);
              return (
                <li key={aba.id} className={aba.id === ativa ? "tb-folha-conversas__linha tb-folha-conversas__linha--aberta" : "tb-folha-conversas__linha"}>
                  {renomeando === aba.id ? (
                    <CampoDeNome id={aba.id} titulo={aba.titulo} aoFechar={() => setRenomeando(null)} />
                  ) : (
                    <button
                      type="button"
                      className="tb-folha-acoes__item tb-folha-conversas__abrir"
                      aria-current={aba.id === ativa ? "page" : undefined}
                      onClick={depois(() => void useLoja.getState().selecionarConversa(aba.id))}
                    >
                      <span className="tb-folha-conversas__nome">
                        {aba.fixada && <Pin size={12} aria-label="Fixada" />}
                        <span>{aba.titulo}</span>
                      </span>
                      {sinal && <span className="tb-abas__situacao" aria-hidden="true">{NOME_DO_SINAL[sinal]}</span>}
                      <Ponto aba={aba} />
                    </button>
                  )}
                  <Menu
                    alinhar="end"
                    largura={220}
                    gatilho={
                      <button type="button" className="tb-folha-conversas__opcoes" aria-label={`Opções de ${aba.titulo}`}>
                        <MoreHorizontal size={18} aria-hidden="true" />
                      </button>
                    }
                    itens={itens(aba.id)}
                  />
                </li>
              );
            })}
          </ul>
          <div className="tb-folha-acoes__lista tb-folha-conversas__pe">
            <button type="button" className="tb-folha-acoes__item" onClick={depois(() => useLoja.getState().novaConversa(bot.id))}>
              <SquarePen size={17} aria-hidden="true" /> Nova conversa
            </button>
            <button type="button" className="tb-folha-acoes__item" onClick={depois(() => useLoja.setState({ arquivadasDe: bot.id }))}>
              <Archive size={17} aria-hidden="true" /> Conversas arquivadas
            </button>
            <button type="button" className="tb-folha-acoes__item" onClick={depois(() => useLoja.getState().definirPainelDireito(true))}>
              <PanelRight size={17} aria-hidden="true" /> Detalhes de {bot.nome}
            </button>
          </div>
          {dialogos}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
