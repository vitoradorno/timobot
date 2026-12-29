import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, Lock, MessageCircle, Plus, RefreshCw, Send, Smartphone } from "lucide-react";
import type { Canal } from "@comum/canais";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import { assinarEventosCanais, useCanais } from "@/estado/canais";
import { useLoja } from "@/estado/loja";
import { ConfirmacaoTelegram, FluxoTelegram, FluxoWhatsAppAviso } from "./CanaisFluxos";
import { CartaoCanal } from "./CartaoCanal";
import { ContasDeEmail } from "./ContasDeEmail";
import { alcanca, usePapel } from "./papel";
import "./AbaCanais.css";

type FluxoNovo = null | "escolher" | "telegram" | "telegram-ok" | "whatsapp-aviso";

export function AbaCanais() {
  const papel = usePapel();
  const bots = useLoja((s) => s.bots);
  const { canais, contatosPorCanal, carregando, carregado, erro, semPermissao, carregar, removerCanal } = useCanais();
  const [fluxo, setFluxo] = useState<FluxoNovo>(null);
  const [canalConfirmado, setCanalConfirmado] = useState<Canal | null>(null);
  const [excluindo, setExcluindo] = useState<Canal | null>(null);

  const podeAdministrar = alcanca(papel, "admin") && !semPermissao;
  const botPadrao = useMemo(() => bots.find((b) => b.principal) ?? bots[0] ?? null, [bots]);

  useEffect(() => {
    if (!alcanca(papel, "admin")) return;
    if (!carregado && !carregando) void carregar();
    return assinarEventosCanais();
  }, [papel, carregado, carregando, carregar]);

  useEffect(() => {
    if (!fluxo) return;
    const aoTecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setCanalConfirmado(null);
        setFluxo(null);
      }
    };
    window.addEventListener("keydown", aoTecla);
    return () => window.removeEventListener("keydown", aoTecla);
  }, [fluxo]);

  if (!podeAdministrar) {
    return (
      <div className="tb-canais__bloqueio">
        <span className="tb-canais__bloqueio-ic" aria-hidden="true">
          <Lock size={20} />
        </span>
        <strong>Só quem administra este espaço pode mexer nos canais</strong>
        <p>Peça para quem administra ligar o Telegram ou o WhatsApp e liberar os contatos por aqui.</p>
      </div>
    );
  }

  if (!carregado && carregando) {
    return (
      <div className="tb-canais__esqueleto" aria-label="Carregando canais">
        <div className="tb-canais__sq-bloco tb-canais__sq-topo" />
        <div className="tb-canais__sq-grade">
          <div className="tb-canais__sq-bloco tb-canais__sq-card" />
          <div className="tb-canais__sq-bloco tb-canais__sq-card" />
        </div>
      </div>
    );
  }

  if (erro && canais.length === 0) {
    return (
      <div className="tb-canais__erro-geral" role="alert">
        <AlertTriangle size={18} />
        <div className="tb-canais__erro-texto">
          <strong>Não consegui carregar os canais</strong>
          <span>{erro}</span>
        </div>
        <Botao variante="primario" tamanho="sm" icone={<RefreshCw size={13} />} onClick={() => void carregar()}>
          Tentar de novo
        </Botao>
      </div>
    );
  }

  if (fluxo === "telegram") {
    return (
      <FluxoTelegram
        bots={bots}
        botInicial={botPadrao?.id ?? ""}
        aoVoltar={() => setFluxo(null)}
        aoConcluir={(canal) => {
          setCanalConfirmado(canal);
          setFluxo("telegram-ok");
        }}
      />
    );
  }

  if (fluxo === "telegram-ok" && canalConfirmado) {
    const bot = bots.find((b) => b.id === canalConfirmado.botId) ?? botPadrao;
    return (
      <ConfirmacaoTelegram
        canal={canalConfirmado}
        bot={bot}
        aoVerCanal={() => {
          setCanalConfirmado(null);
          setFluxo(null);
        }}
      />
    );
  }

  if (fluxo === "whatsapp-aviso") {
    return (
      <FluxoWhatsAppAviso
        bots={bots}
        botInicial={botPadrao?.id ?? ""}
        aoVoltar={() => setFluxo(null)}
        aoConcluir={() => setFluxo(null)}
      />
    );
  }

  if (canais.length === 0 || fluxo === "escolher") {
    return (
      <div className="tb-canais">
        {canais.length > 0 && (
          <div className="tb-canais__voltar">
            <Botao variante="fantasma" tamanho="sm" icone={<ArrowLeft size={14} />} onClick={() => setFluxo(null)}>
              Voltar aos canais
            </Botao>
          </div>
        )}
        <div className="tb-canais__heroi">
          <div className="tb-canais__cena" aria-hidden="true">
            <div className="tb-canais__celular">
              <Smartphone size={22} strokeWidth={1.6} />
              <span className="tb-canais__balao-mini" />
            </div>
            <span className="tb-canais__pontos">
              <span />
              <span />
              <span />
            </span>
            <AvatarBot
              forma={botPadrao?.forma ?? "bolinha"}
              cor={botPadrao?.cor ?? "preto"}
              tamanho={56}
              humor="atento"
              fundoRecorte="var(--fundo)"
            />
          </div>
          <p className="tb-canais__resumo">
            Fale com seus bots pelo Telegram ou pelo WhatsApp na mesma conversa que você vê aqui. Ninguém entra sem um
            código liberado por quem administra este espaço.
          </p>
        </div>

        <div className="tb-canais__opcoes">
          <button type="button" className="tb-canal-escolha" onClick={() => setFluxo("telegram")}>
            <span className="tb-canal-escolha__ic tb-canal-escolha__ic--tg" aria-hidden="true">
              <Send size={20} />
            </span>
            <strong>Telegram</strong>
            <span>Liga um bot criado no BotFather. Recebe texto, fotos, áudio e documentos.</span>
            <span className="tb-canal-escolha__cta">Ligar Telegram</span>
          </button>

          <button type="button" className="tb-canal-escolha" onClick={() => setFluxo("whatsapp-aviso")}>
            <span className="tb-canal-escolha__ic tb-canal-escolha__ic--wa" aria-hidden="true">
              <MessageCircle size={20} />
            </span>
            <strong>WhatsApp</strong>
            <span>Conecta lendo um código QR no celular. Use um número dedicado.</span>
            <span className="tb-canal-escolha__cta">Ligar WhatsApp</span>
          </button>
        </div>

        {canais.length === 0 && <ContasDeEmail />}
      </div>
    );
  }

  // Uma única ação preta principal por tela: primeiro pedido aberto, depois canal caído, senão "Adicionar canal".
  const primeiroComPedido = canais.find((c) => (contatosPorCanal[c.id] ?? []).some((ct) => ct.estado === "pedindo"));
  const primeiroCaido = !primeiroComPedido ? canais.find((c) => c.estado === "erro") : undefined;
  const acaoNoTopoPrimaria = !primeiroComPedido && !primeiroCaido;

  return (
    <div className="tb-canais">
      <div className="tb-canais__topo">
        <p>
          O que chega pelo Telegram ou pelo WhatsApp entra na conversa do bot escolhido, com a marca do canal. Quem você
          permitir fala como se fosse do time.
        </p>
        <Botao
          variante={acaoNoTopoPrimaria ? "primario" : "contorno"}
          icone={<Plus size={14} />}
          onClick={() => setFluxo("escolher")}
        >
          Adicionar canal
        </Botao>
      </div>

      {erro && (
        <div className="tb-canais__aviso-inline" role="alert">
          <AlertTriangle size={15} />
          <span>{erro}</span>
        </div>
      )}

      <div className="tb-canais__lista">
        {canais.map((canal) => {
          const destaque =
            primeiroComPedido?.id === canal.id ? "pedido" : primeiroCaido?.id === canal.id ? "erro" : null;
          return (
            <CartaoCanal
              key={canal.id}
              canal={canal}
              bots={bots}
              contatos={contatosPorCanal[canal.id] ?? []}
              destaquePrimario={destaque}
              aoExcluir={() => setExcluindo(canal)}
            />
          );
        })}
      </div>

      <ContasDeEmail />

      {excluindo && (
        <DialogoConfirmar
          titulo={`Desconectar ${excluindo.nome}?`}
          texto={
            excluindo.tipo === "whatsapp"
              ? "O Timobot sai deste aparelho no WhatsApp e apaga a sessão e os contatos liberados deste canal. As conversas já salvas continuam aqui."
              : "O bot para de responder no Telegram e os contatos liberados deste canal são apagados. As conversas já salvas continuam aqui."
          }
          acao="Desconectar"
          perigo
          aoConfirmar={() => void removerCanal(excluindo.id)}
          aoFechar={() => setExcluindo(null)}
        />
      )}
    </div>
  );
}
