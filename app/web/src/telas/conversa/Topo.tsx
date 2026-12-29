/** A barra flutuante de cima: voltar (celular) ou abrir a lateral, o nome de quem se fala, conversa nova e compartilhar. */
import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, PanelLeft, PanelRight, Pencil, Plus, SquarePen, Users } from "lucide-react";
import type { Bot, Grupo } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { AvatarGrupo } from "@/componentes/AvatarGrupo";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { DialogoTexto } from "@/componentes/Dialogo";
import { Dica } from "@/componentes/Dica";
import { Menu } from "@/componentes/Menu";
import { MenuCompartilhar } from "@/componentes/MenuCompartilhar";
import { useLoja } from "@/estado/loja";
import { JANELA_SOLO } from "@/estado/util";
import { sinalDa, type Aba } from "./Abas.logica";
import { FolhaDeConversas } from "./FolhaDeConversas";
import { Ponto } from "./Ponto";

interface Props {
  bot: Bot | null;
  grupo: Grupo | null;
  abas: Aba[];
  conversaId: string;
}

export function Topo({ bot, grupo, abas, conversaId }: Props) {
  const lateral = useLoja((s) => s.preferencias.lateral);
  const painelAberto = useLoja((s) => s.painelDireitoAberto);
  const [folha, setFolha] = useState(false);
  const varias = abas.length > 1;
  const aberta = abas.find((a) => a.id === conversaId);
  const outras = abas.filter((a) => a.id !== conversaId);
  const urgente = outras.find((a) => sinalDa(a) === "esperando") ?? outras.find((a) => sinalDa(a) === "nao-lida") ?? outras.find((a) => sinalDa(a));

  return (
    <header className="tb-conversa__topo">
      <div className="tb-conversa__topo-esq">
        {!JANELA_SOLO && (
          <>
            {/* No celular a lista é outra tela, e este é o caminho de volta para ela. */}
            <div className="tb-conversa__flutuantes tb-so-movel">
              <BotaoIcone
                rotulo="Voltar para a lista"
                variante="flutuante"
                tamanho={36}
                onClick={() => useLoja.setState({ menuMovelAberto: true })}
              >
                <ChevronLeft size={18} strokeWidth={1.8} />
              </BotaoIcone>
            </div>
            {lateral === "oculta" && (
              <div className="tb-conversa__flutuantes tb-so-mesa">
                <Dica texto="Abrir barra lateral" teclas={["Ctrl", "\\"]} lado="bottom">
                  <BotaoIcone rotulo="Abrir barra lateral" variante="flutuante" tamanho={36} onClick={() => useLoja.getState().ciclarLateral()}>
                    <PanelLeft size={16} strokeWidth={1.7} />
                  </BotaoIcone>
                </Dica>
                <Dica texto="Novo Bot" teclas={["Alt", "N"]} lado="bottom">
                  <BotaoIcone
                    rotulo="Criar novo bot"
                    variante="flutuante"
                    tamanho={36}
                    onClick={() => useLoja.setState({ modalCriarBot: true })}
                  >
                    <Plus size={16} strokeWidth={1.8} />
                  </BotaoIcone>
                </Dica>
              </div>
            )}
          </>
        )}
        {bot && (
          <span className="tb-so-movel">
            <NovaConversa botId={bot.id} />
          </span>
        )}
      </div>

      <div className="tb-conversa__topo-centro">
        {bot ? (
          <>
            <span className={varias ? "tb-pilula-caixa tb-so-mesa" : "tb-pilula-caixa"}>
              <button
                type="button"
                className={["tb-pilula-bot", painelAberto ? "tb-pilula-bot--aberta" : ""].join(" ")}
                aria-expanded={painelAberto}
                onClick={() => useLoja.getState().definirPainelDireito(!painelAberto)}
                title="Detalhes do bot (Ctrl+Alt+B)"
              >
                <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={23} humor="descanso" reage={false} />
                <span className="tb-pilula-bot__nome">{bot.nome}</span>
                <ChevronRight size={14} className="tb-pilula-bot__seta" aria-hidden="true" />
              </button>
            </span>
            {/* No celular não há faixa de abas: o título da conversa abre a lista delas. */}
            {varias && (
              <span className="tb-pilula-caixa tb-so-movel">
                <button type="button" className="tb-pilula-bot tb-pilula-bot--conversas" aria-haspopup="dialog" aria-expanded={folha} onClick={() => setFolha(true)}>
                  <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={23} humor="descanso" reage={false} />
                  <span className="sr-only">Conversas com {bot.nome}. Aberta:</span>
                  <span className="tb-pilula-bot__nome">{conversaId === bot.id ? bot.nome : (aberta?.titulo ?? bot.nome)}</span>
                  <ChevronDown size={14} aria-hidden="true" />
                  {urgente && <Ponto aba={urgente} />}
                </button>
              </span>
            )}
          </>
        ) : (
          grupo && <PilulaGrupo grupo={grupo} />
        )}
      </div>

      <div className="tb-conversa__topo-dir">
        {bot && (
          <>
            <span className="tb-so-mesa">
              <NovaConversa botId={bot.id} />
            </span>
            <MenuCompartilhar bot={bot} conversaId={conversaId} />
          </>
        )}
      </div>
      {folha && bot && <FolhaDeConversas bot={bot} abas={abas} ativa={conversaId} aoFechar={() => setFolha(false)} />}
    </header>
  );
}

function NovaConversa({ botId }: { botId: string }) {
  return (
    <Dica texto="Nova conversa" teclas={["Alt", "Shift", "N"]} lado="bottom">
      <BotaoIcone rotulo="Nova conversa" variante="flutuante" tamanho={36} onClick={() => useLoja.getState().novaConversa(botId)}>
        <SquarePen size={16} strokeWidth={1.7} />
      </BotaoIcone>
    </Dica>
  );
}

/** Topo da conversa em grupo: abre a lista de quem participa. */
function PilulaGrupo({ grupo }: { grupo: Grupo }) {
  const bots = useLoja((s) => s.bots);
  const [renomeando, setRenomeando] = useState(false);
  const membros = grupo.membros.map((id) => bots.find((b) => b.id === id)).filter((b) => b !== undefined);

  return (
    <>
      <Menu
        alinhar="center"
        distancia={8}
        largura={220}
        gatilho={
          <button type="button" className="tb-pilula-bot">
            <AvatarGrupo membros={grupo.membros} tamanho={23} fundoRecorte="var(--fundo-elevado)" />
            <span className="tb-pilula-bot__nome">{grupo.nome}</span>
          </button>
        }
        itens={[
          ...membros.map((b) => ({
            rotulo: b.nome,
            icone: <AvatarBot forma={b.forma} cor={b.cor} tamanho={18} humor="descanso" reage={false} />,
            aoClicar: () => void useLoja.getState().abrirBot(b.id),
          })),
          { tipo: "divisor" as const },
          { rotulo: "Detalhes do grupo", icone: <PanelRight size={14} />, aoClicar: () => useLoja.getState().definirPainelDireito(true) },
          { rotulo: "Editar grupo", icone: <Users size={14} />, aoClicar: () => useLoja.getState().editarGrupo(grupo.id) },
          { rotulo: "Renomear grupo", icone: <Pencil size={14} />, aoClicar: () => setRenomeando(true) },
        ]}
      />
      {renomeando && (
        <DialogoTexto
          titulo="Renomear grupo"
          rotulo="Nome do grupo"
          valorInicial={grupo.nome}
          acao="Salvar"
          aoSalvar={(nome) => void useLoja.getState().atualizarGrupo(grupo.id, { nome })}
          aoFechar={() => setRenomeando(false)}
        />
      )}
    </>
  );
}
