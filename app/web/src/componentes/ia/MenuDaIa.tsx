// Adaptado de OpenMausBot (Apache-2.0): src/components/SimpleModelMenu.tsx
import type { ReactNode } from "react";
import { ChevronLeft, Plus } from "lucide-react";
import type { Bot, EstadoMotor, Preferencias } from "@comum/tipos";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Botao } from "@/componentes/Botao";
import { Esforcos } from "./EscolherIa";
import { ListaDeModelos } from "./ListaDeModelos";
import { MarcaDaIa } from "./MarcaDaIa";
import { avisoDaFonte, escolhaDoEspaco, fontesDaConversa, fontesParaMostrar, fonteDaEscolha, iaEmUso, nomeDaEscolha, novaIaDoBot, problemaDaIa, segueOEspaco, type Fonte, type IaDoBot } from "./regras";
import "./MenuDaIa.css";

interface Props {
  bot: Bot;
  /** respondendo agora: a troca só pega na próxima resposta */
  ocupado: boolean;
  fontes: Fonte[];
  motores: EstadoMotor[];
  preferencias: Preferencias;
  aoTrocar: (nova: IaDoBot) => void;
  /** só para quem administra */
  aoLigar?: () => void;
  /** no grupo, volta para a lista de participantes */
  aoVoltar?: () => void;
  recado?: ReactNode;
}

/**
 * A troca de IA de um bot, sem sair da conversa. Escolher já vale: não há botão de salvar. O que está ligado vem
 * primeiro, separado por de onde vem; o que falta ligar fica no fim.
 */
export function MenuDaIa({ bot, ocupado, fontes, motores, preferencias: p, aoTrocar, aoLigar, aoVoltar, recado }: Props) {
  const { ligadas, desligadas } = fontesDaConversa(fontes);
  // Programa que ninguém instalou não é pendência: quem quiser chega nele por "Ligar outra IA".
  const comProblema = fontesParaMostrar(desligadas);
  const seguindo = segueOEspaco(bot, p);
  const espaco = escolhaDoEspaco(p);
  const emUso = iaEmUso(bot, p);
  const problema = problemaDaIa(emUso, fontes);
  const rotulo = `IA de ${bot.nome}`;

  return (
    <div className="tb-menu-ia">
      <header className="tb-menu-ia__topo">
        {aoVoltar && (
          <BotaoIcone rotulo="Voltar para a lista de bots" tamanho={28} onClick={aoVoltar}>
            <ChevronLeft size={16} />
          </BotaoIcone>
        )}
        <span>
          <strong>{rotulo}</strong>
          <span className={problema ? "tb-menu-ia__problema" : undefined}>
            {problema ? `${problema}. Escolha outra.` : ocupado ? "Está respondendo: a troca vale na próxima resposta." : "Vale para todas as conversas e rotinas."}
          </span>
        </span>
      </header>

      <ListaDeModelos
        rotulo={rotulo}
        fontes={ligadas}
        marcada={seguindo ? null : bot}
        automatico={{ texto: `A IA do espaço: ${nomeDaEscolha(espaco, fontes, motores)}`, marcado: seguindo }}
        aoEscolher={(e) => aoTrocar(novaIaDoBot(bot, e, p, fontes))}
        rodape={
          (comProblema.length > 0 || aoLigar) && (
            <section className="tb-menu-ia__fora" aria-label="IAs que não estão ligadas">
              {comProblema.map((f) => (
                <div key={f.id}>
                  <MarcaDaIa fonte={f} motor={f.motor} />
                  <span title={f.nome}>{f.nome}</span>
                  <span>{avisoDaFonte(f)}</span>
                  {aoLigar && (
                    <Botao variante="contorno" tamanho="sm" aria-label={`${f.estado === "falta_entrar" ? "Ligar" : "Resolver"} ${f.nome}`} onClick={aoLigar}>
                      {f.estado === "falta_entrar" ? "Ligar" : "Resolver"}
                    </Botao>
                  )}
                </div>
              ))}
              {aoLigar && (
                <button type="button" onClick={aoLigar}>
                  <Plus size={15} aria-hidden="true" />
                  Ligar outra IA
                </button>
              )}
            </section>
          )
        }
      />

      <Esforcos
        esforcos={fonteDaEscolha(emUso, fontes)?.esforcos ?? motores.find((m) => m.id === emUso.motor)?.esforcos ?? []}
        valor={emUso.esforco}
        aoMudar={(esforco) => aoTrocar({ motor: bot.motor, modelo: bot.modelo, esforco })}
      />
      <div className="tb-menu-ia__recado" role="status">
        {recado}
      </div>
    </div>
  );
}
