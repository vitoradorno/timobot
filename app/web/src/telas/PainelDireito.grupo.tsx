import { Settings2, Star, X } from "lucide-react";
import type { Grupo } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { AvatarGrupo } from "@/componentes/AvatarGrupo";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Cartao } from "@/componentes/Cartao";
import { useLoja } from "@/estado/loja";
import { MODOS } from "./ModalCriarGrupo.cenas";

/** O painel de um grupo: quem está nele, o que cada um está fazendo e como conversam. */
export function GrupoNoPainel({ grupo }: { grupo: Grupo }) {
  const bots = useLoja((s) => s.bots);
  const membros = grupo.membros.map((id) => bots.find((b) => b.id === id)).filter((b) => b !== undefined);
  const modo = MODOS.find((m) => m.id === grupo.modo) ?? MODOS[0];
  const lider = grupo.modo === "lider" ? (membros.find((b) => b.id === grupo.liderId) ?? membros[0]) : undefined;

  return (
    <>
      <div className="tb-painel__topo tb-painel__topo--fim">
        <BotaoIcone
          rotulo="Fechar painel"
          variante="flutuante"
          tamanho={36}
          onClick={() => useLoja.getState().definirPainelDireito(false)}
        >
          <X size={16} strokeWidth={1.7} />
        </BotaoIcone>
      </div>

      <div className="tb-painel__cabeca">
        <AvatarGrupo membros={grupo.membros} tamanho={60} fundoRecorte="var(--fundo)" />
        <h2 className="tb-painel__nome tb-painel__nome--grupo" title={grupo.nome}>
          {grupo.nome}
        </h2>
      </div>

      <div className="tb-painel__corpo rolavel">
        <div className="tb-painel__secoes">
          <div className="tb-painel__bloco">
            <div className="tb-painel__rotulo">Participam</div>
            <Cartao dividido>
              {membros.map((b) => (
                <button key={b.id} type="button" className="tb-painel__membro" onClick={() => void useLoja.getState().selecionarConversa(b.id)}>
                  <AvatarBot
                    forma={b.forma}
                    cor={b.cor}
                    tamanho={28}
                    humor={b.estado === "trabalhando" ? "trabalhando" : "descanso"}
                    reage={false}
                    fundoRecorte="var(--fundo-elevado)"
                  />
                  <span className="tb-painel__rotina-info">
                    <span className="tb-painel__rotina-nome">{b.nome}</span>
                    <span className="tb-painel__rotina-estado">{b.atividade || b.resumo || "Parado"}</span>
                  </span>
                  {lider?.id === b.id && <Star size={13} fill="currentColor" className="tb-painel__lider" aria-label="decide quem fala" />}
                </button>
              ))}
            </Cartao>
          </div>

          <div className="tb-painel__bloco">
            <div className="tb-painel__rotulo">Como conversam</div>
            <Cartao className="tb-painel__sobre-card">
              <div className="tb-painel__rotina-nome">{lider ? `${lider.nome} decide quem fala` : modo.nome}</div>
              <div className="tb-painel__rotina-estado">{modo.explica}</div>
            </Cartao>
          </div>

          <Botao icone={<Settings2 size={15} />} onClick={() => useLoja.getState().editarGrupo(grupo.id)}>
            Editar grupo
          </Botao>
        </div>
      </div>
    </>
  );
}
