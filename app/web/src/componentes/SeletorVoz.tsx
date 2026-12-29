import { useState } from "react";
import { Popover } from "radix-ui";
import { Check, ChevronDown, Play } from "lucide-react";
import type { Bot } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { IDIOMAS_DISPONIVEIS, VOZES_DISPONIVEIS } from "@/estado/dadosExemplo";
import { calar, falar } from "@/estado/voz";
import "./SeletorVoz.css";

interface Props {
  bot: Bot;
  aoMudar: (voz: Bot["voz"]) => void;
}

const PASSOS_VELOCIDADE = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0];

export function SeletorVoz({ bot, aoMudar }: Props) {
  const [aberto, setAberto] = useState(false);
  const [idiomasAberto, setIdiomasAberto] = useState(false);

  const idiomaAtual =
    IDIOMAS_DISPONIVEIS.find((i) => i.id === bot.voz.idioma)?.nome ?? "Detectar automaticamente";

  const indiceVelocidade = Math.max(
    0,
    PASSOS_VELOCIDADE.findIndex((v) => Math.abs(v - bot.voz.velocidade) < 0.13),
  );

  const ouvirAmostra = (nomeVoz: string) =>
    void falar(`Oi! Eu sou ${bot.nome}, e esta é a voz ${nomeVoz}.`, { ...bot.voz, nome: nomeVoz });

  return (
    <Popover.Root
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (!v) calar();
      }}
    >
      <Popover.Trigger asChild>
        <button type="button" className={["tb-voz-gatilho", aberto ? "tb-voz-gatilho--aberto" : ""].join(" ")}>
          <span>{bot.voz.nome || "Brisa"}</span>
          <ChevronDown size={13} />
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          side="top"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="tb-voz-popover"
        >
          {/* Faixa 1: Velocidade */}
          <div className="tb-voz-velocidade">
            <span className="tb-voz-velocidade__rotulo">Velocidade</span>
            <div className="tb-voz-regua" role="radiogroup" aria-label="Velocidade da voz">
              <div
                className="tb-voz-regua__cheia"
                style={{ width: `${(indiceVelocidade / (PASSOS_VELOCIDADE.length - 1)) * 100}%` }}
              />
              {PASSOS_VELOCIDADE.map((v, i) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={i === indiceVelocidade}
                  aria-label={`${v.toFixed(2).replace(".", ",")}x`}
                  className={["tb-voz-regua__ponto", i === indiceVelocidade ? "tb-voz-regua__ponto--ativo" : ""].join(" ")}
                  onClick={() => aoMudar({ ...bot.voz, velocidade: v })}
                />
              ))}
            </div>
            <span className="tb-voz-velocidade__valor">{bot.voz.velocidade.toFixed(1).replace(".", ",")}x</span>
          </div>

          {/* Faixa 2: Grade 2 colunas de vozes */}
          <div className="tb-voz-grade rolavel">
            {VOZES_DISPONIVEIS.map((v) => {
              const selecionada = bot.voz.nome.toLowerCase() === v.nome.toLowerCase();
              return (
                <div
                  key={v.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => aoMudar({ ...bot.voz, nome: v.nome })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      aoMudar({ ...bot.voz, nome: v.nome });
                    }
                  }}
                  className={["tb-voz-card", selecionada ? "tb-voz-card--ativa" : ""].join(" ")}
                >
                  <div className="tb-voz-card__topo">
                    {selecionada ? (
                      <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={16} humor="atento" reage={false} />
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      className="tb-voz-card__ouvir"
                      aria-label={`Ouvir voz ${v.nome}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        ouvirAmostra(v.nome);
                      }}
                    >
                      <Play size={11} />
                    </button>
                  </div>
                  <div className="tb-voz-card__nome">{v.nome}</div>
                  <div className="tb-voz-card__desc">{v.descricao}</div>
                </div>
              );
            })}
          </div>

          {/* Faixa 3: Idioma */}
          <div className="tb-voz-rodape">
            <span className="tb-voz-rodape__rotulo">Idioma</span>
            <Popover.Root open={idiomasAberto} onOpenChange={setIdiomasAberto}>
              <Popover.Trigger asChild>
                <button type="button" className="tb-voz-idioma-btn">
                  <span>{idiomaAtual}</span>
                  <ChevronDown size={13} />
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  side="top"
                  align="end"
                  sideOffset={6}
                  className="tb-voz-idiomas rolavel"
                >
                  {IDIOMAS_DISPONIVEIS.map((id) => {
                    const ativo = bot.voz.idioma === id.id;
                    return (
                      <button
                        key={id.id}
                        type="button"
                        className={["tb-voz-idioma-item", ativo ? "tb-voz-idioma-item--ativo" : ""].join(" ")}
                        onClick={() => {
                          aoMudar({ ...bot.voz, idioma: id.id });
                          setIdiomasAberto(false);
                        }}
                      >
                        <span>{id.nome}</span>
                        {ativo && <Check size={14} />}
                      </button>
                    );
                  })}
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
