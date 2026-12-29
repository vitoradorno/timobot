import { useEffect } from "react";
import type { Bot } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Cartao } from "@/componentes/Cartao";
import { resumoPadraoComputador, useComputador } from "@/estado/computador";
import { useLoja } from "@/estado/loja";
import { useConta } from "@/estado/conta";
import { useNaTela } from "@/estado/miniatura";
import { faseDoComputador, quemControla } from "@/telas/computador/fases";
import { useFotoDoComputador } from "@/telas/computador/foto";
import { fraseDoComputador } from "@/telas/computador/frases";
import { useNomeDoColega } from "@/telas/computador/pessoas";
import { origemDe } from "@/telas/computador/voo";
import "./CartaoComputador.css";

interface Props {
  bot: Bot;
  /** versão da página do bot: linha mais alta e miniatura maior */
  grande?: boolean;
}

export function CartaoComputador({ bot, grande = false }: Props) {
  const modoExemplo = useLoja((s) => s.modoExemplo);
  const resumo = useComputador((s) => s.resumos[bot.id]) ?? resumoPadraoComputador(bot.id);
  const carregar = useComputador((s) => s.carregar);
  const abrirVisor = useComputador((s) => s.abrirVisor);

  const [raizRef, naTela] = useNaTela<HTMLDivElement>();
  const foto = useFotoDoComputador(bot.id, naTela && resumo.estado === "ativo");

  useEffect(() => {
    if (!modoExemplo) void carregar(bot.id);
  }, [bot.id, carregar, modoExemplo]);

  const caixa = useComputador((s) => s.caixa);
  const minhaConta = useConta((s) => s.inicio?.conta?.id ?? null);
  const colega = useNomeDoColega(resumo.noControle);
  const fase = faseDoComputador(resumo, caixa);
  const textoEstado = (fase === "erro" && resumo.erro) || fraseDoComputador(bot, resumo, fase, quemControla(resumo, minhaConta), colega);

  const mostrarDormindo = resumo.estado !== "ativo" || !foto;

  return (
    <div ref={raizRef}>
      <Cartao className={grande ? "tb-cartao-pc tb-cartao-pc--grande" : "tb-cartao-pc"}>
        <button
          type="button"
          className="tb-cartao-pc__botao"
          onClick={(e) => abrirVisor(bot.id, { origem: origemDe(e.currentTarget) })}
          aria-label={`Abrir computador de ${bot.nome}. Estado: ${textoEstado}`}
        >
          <span className="tb-cartao-pc__info">
            <span className="tb-cartao-pc__titulo">Computador</span>
            <span
              className={[
                "tb-cartao-pc__estado",
                resumo.estado === "erro" ? "tb-cartao-pc__estado--erro" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              title={resumo.estado === "erro" ? textoEstado : undefined}
            >
              {textoEstado}
            </span>
          </span>

          <span className="tb-cartao-pc__mini" data-computador-de={bot.id} aria-hidden="true">
            {mostrarDormindo ? (
              <span className="tb-cartao-pc__repouso">
                <span className="tb-cartao-pc__avatar">
                  <AvatarBot
                    forma={bot.forma}
                    cor={bot.cor}
                    tamanho={grande ? 27 : 22}
                    humor={fase === "dormindo" ? "dormindo" : "descanso"}
                    reage={false}
                  />
                </span>
                {resumo.estado === "repouso" && (
                  <span className="tb-cartao-pc__zzz">
                    <span className="tb-cartao-pc__z tb-cartao-pc__z--1">z</span>
                    <span className="tb-cartao-pc__z tb-cartao-pc__z--2">z</span>
                  </span>
                )}
              </span>
            ) : (
              <img src={foto} alt="" className="tb-cartao-pc__foto" />
            )}
          </span>
        </button>
      </Cartao>
    </div>
  );
}
