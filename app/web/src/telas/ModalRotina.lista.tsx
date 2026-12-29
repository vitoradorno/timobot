import {
  AlertTriangle,
  Clock,
  FolderOpen,
  GitBranch,
  Globe,
  Mail,
  MessageSquare,
  Plus,
  Sparkles,
} from "lucide-react";
import type { Bot, Rotina } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { Chave } from "@/componentes/Chave";
import { formatarDataRotina } from "./ModalRotina.historico";

interface Props {
  bot: Bot;
  rotinas: Rotina[];
  aoAbrir: (rotinaId: string) => void;
  aoCriarNova: () => void;
  aoAlternar: (rotina: Rotina, ativa: boolean) => void;
}

function IconeGatilho({ tipo }: { tipo: Rotina["gatilho"]["tipo"] }) {
  if (tipo === "email") return <Mail size={15} />;
  if (tipo === "chamada") return <Globe size={15} />;
  if (tipo === "canal") return <MessageSquare size={15} />;
  if (tipo === "rotina") return <GitBranch size={15} />;
  if (tipo === "arquivo") return <FolderOpen size={15} />;
  return <Clock size={15} />;
}

function textoProxima(r: Rotina): { texto: string; apagado: boolean } {
  if (!r.ativa) return { texto: "Pausada", apagado: true };
  if (r.gatilho.tipo !== "horario") return { texto: "Por evento", apagado: false };
  if (!r.proximaEm) return { texto: "Sem data", apagado: true };
  return { texto: formatarDataRotina(r.proximaEm), apagado: false };
}

function textoUltimoResultado(r: Rotina): { rotulo: string; tom: "ok" | "erro" | "aviso" | "neutro" } {
  if (r.pausadaPor) return { rotulo: "Pausada por erro", tom: "erro" };
  if (!r.ultimaEm && !r.ultimoEstado) return { rotulo: "Nunca rodou", tom: "neutro" };
  if (r.ultimoEstado === "concluida") return { rotulo: "Concluída", tom: "ok" };
  if (r.ultimoEstado === "erro") return { rotulo: "Erro", tom: "erro" };
  if (r.ultimoEstado === "interrompida") return { rotulo: "Interrompida", tom: "neutro" };
  if (r.ultimoEstado === "rodando" || r.ultimoEstado === "fila") return { rotulo: "Rodando", tom: "aviso" };
  return { rotulo: "Verificada", tom: "neutro" };
}

/** Lista completa das rotinas de um bot com próxima vez, última vez e resultado. */
export function ListaRotinasBot({ bot, rotinas, aoAbrir, aoCriarNova, aoAlternar }: Props) {
  if (rotinas.length === 0) {
    return (
      <div className="tb-rot-vazio">
        <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={48} humor="descanso" />
        <div className="tb-rot-vazio__titulo">Nenhuma rotina para {bot.nome}</div>
        <p className="tb-rot-vazio__texto">
          Crie uma rotina por horário ou por acontecimento para {bot.nome} agir no momento certo.
        </p>
        <Botao variante="primario" icone={<Plus size={14} />} onClick={aoCriarNova}>
          Criar primeira rotina
        </Botao>
      </div>
    );
  }

  return (
    <div className="tb-rot-lista">
      <div className="tb-rot-lista__cabecalho" aria-hidden="true">
        <span>Rotina</span>
        <span>Próxima vez</span>
        <span>Última vez</span>
        <span>Resultado</span>
      </div>
      <div role="list" className="tb-rot-lista__itens">
        {rotinas.map((r) => {
          const res = textoUltimoResultado(r);
          const prox = textoProxima(r);
          return (
            <div
              key={r.id}
              role="listitem"
              className={["tb-rot-lista__item", r.pausadaPor ? "tb-rot-lista__item--pausada" : ""].join(" ")}
            >
              <button
                type="button"
                className="tb-rot-lista__abrir"
                onClick={() => aoAbrir(r.id)}
              >
                <span className="tb-rot-lista__col-principal">
                  <span className="tb-rot-lista__ic" aria-hidden="true">
                    {r.pausadaPor ? <AlertTriangle size={15} /> : <IconeGatilho tipo={r.gatilho.tipo} />}
                  </span>
                  <span className="tb-rot-lista__textos">
                    <span className="tb-rot-lista__nome">{r.nome}</span>
                    <span className="tb-rot-lista__quando">
                      <span className="tb-rot-lista__quando-texto">{r.quando}</span>
                      {r.conferencia && (
                        <span className="tb-rot-lista__tag-conf">
                          <Sparkles size={11} aria-hidden="true" />
                          Confere antes
                        </span>
                      )}
                    </span>
                  </span>
                </span>

                <span
                  className={["tb-rot-lista__meta", prox.apagado ? "tb-rot-lista__meta--apagado" : ""].join(" ")}
                  data-rotulo="Próxima"
                >
                  {prox.texto}
                </span>

                <span
                  className={["tb-rot-lista__meta", !r.ultimaEm ? "tb-rot-lista__meta--apagado tb-rot-lista__meta--nunca" : ""].join(" ")}
                  data-rotulo="Última"
                >
                  {r.ultimaEm ? formatarDataRotina(r.ultimaEm) : "Ainda não"}
                </span>

                <span className={`tb-rot-lista__res tb-rot-lista__res--${res.tom}`}>
                  {res.rotulo}
                </span>
              </button>

              <div className="tb-rot-lista__chave">
                <Chave
                  pequena
                  ligada={r.ativa}
                  rotulo={`Ativar rotina ${r.nome}`}
                  aoMudar={(v) => aoAlternar(r, v)}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
