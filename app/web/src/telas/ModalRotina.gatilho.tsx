import { useMemo, useState } from "react";
import {
  Check,
  Clock,
  Copy,
  FolderOpen,
  GitBranch,
  Globe,
  Mail,
  MessageSquare,
  RefreshCw,
} from "lucide-react";
import type { Gatilho } from "@comum/rotina";
import type { Rotina } from "@comum/tipos";
import { Botao } from "@/componentes/Botao";
import { Campo } from "@/componentes/Campo";
import { Selecao } from "@/componentes/Selecao";
import { base } from "@/estado/rota";
import { ModalRotinaCanal } from "./ModalRotina.canal";
import { ModalRotinaEmail } from "./ModalRotina.email";
import { ModalRotinaHorario } from "./ModalRotina.horario";

const CARTAO_GATILHO: Array<{
  tipo: Gatilho["tipo"];
  titulo: string;
  resumo: string;
  Icone: typeof Clock;
}> = [
  { tipo: "horario", titulo: "Horário", resumo: "Hora marcada", Icone: Clock },
  { tipo: "email", titulo: "E-mail", resumo: "Chegou na caixa", Icone: Mail },
  { tipo: "chamada", titulo: "Chamada", resumo: "Link externo", Icone: Globe },
  { tipo: "canal", titulo: "Canal", resumo: "Telegram, WhatsApp", Icone: MessageSquare },
  { tipo: "rotina", titulo: "Outra rotina", resumo: "Em sequência", Icone: GitBranch },
  { tipo: "arquivo", titulo: "Arquivo", resumo: "Pasta do bot", Icone: FolderOpen },
];

interface Props {
  rotinaAtual: Rotina | null;
  outrasRotinas: Rotina[];
  gatilho: Gatilho;
  cron: string;
  fuso: string;
  fraseHorario: string;
  enderecoChamadaVisivel: string | null;
  chamadaRecebidaEm: string | null;
  regenerandoChamada: boolean;
  aoMudarGatilho: (g: Gatilho) => void;
  aoMudarHorario: (proximo: { cron: string; quando: string; fuso: string; frase: string }) => void;
  aoRegenerarChamada: () => void;
}

function formariaCiclo(rotinaId: string | null, candidataId: string, todas: Rotina[]): boolean {
  if (rotinaId && candidataId === rotinaId) return true;
  const porId = new Map(todas.map((r) => [r.id, r]));
  const visitadas = new Set<string>();
  let cursor = porId.get(candidataId);
  while (cursor) {
    if (rotinaId && cursor.id === rotinaId) return true;
    if (visitadas.has(cursor.id)) return true;
    visitadas.add(cursor.id);
    if (cursor.gatilho.tipo !== "rotina") break;
    cursor = porId.get(cursor.gatilho.rotinaId);
  }
  return false;
}

function formatarHoraRecebida(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function ModalRotinaGatilho({
  rotinaAtual,
  outrasRotinas,
  gatilho,
  cron,
  fuso,
  fraseHorario,
  enderecoChamadaVisivel,
  chamadaRecebidaEm,
  regenerandoChamada,
  aoMudarGatilho,
  aoMudarHorario,
  aoRegenerarChamada,
}: Props) {
  const [copiou, setCopiou] = useState<"url" | "curl" | null>(null);

  const copiar = (texto: string, qual: "url" | "curl") => {
    void navigator.clipboard?.writeText(texto);
    setCopiou(qual);
    window.setTimeout(() => setCopiou((atual) => (atual === qual ? null : atual)), 1800);
  };

  const opcoesRotina = useMemo(() => {
    return outrasRotinas
      .filter((r) => !formariaCiclo(rotinaAtual?.id ?? null, r.id, outrasRotinas))
      .map((r) => ({ valor: r.id, rotulo: r.nome, descricao: r.quando }));
  }, [outrasRotinas, rotinaAtual]);

  const urlExemplo =
    enderecoChamadaVisivel ??
    `${typeof location !== "undefined" ? location.origin : ""}${base() || "/e/seu_espaco"}/gatilhos/<codigo-secreto>`;

  const comandoCurl = `curl -X POST "${urlExemplo}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"evento":"novo_pedido"}'`;

  const escolheuTipo = (tipo: Gatilho["tipo"]) => {
    if (tipo === gatilho.tipo) return;
    if (tipo === "horario") aoMudarGatilho({ tipo: "horario" });
    else if (tipo === "email") aoMudarGatilho({ tipo: "email", contaId: "", pasta: "INBOX" });
    else if (tipo === "chamada") aoMudarGatilho({ tipo: "chamada" });
    else if (tipo === "canal") aoMudarGatilho({ tipo: "canal", canalId: "", contem: null });
    else if (tipo === "rotina") {
      aoMudarGatilho({ tipo: "rotina", rotinaId: opcoesRotina[0]?.valor ?? "" });
    } else {
      aoMudarGatilho({ tipo: "arquivo", pasta: "" });
    }
  };

  const primeiraChamada = chamadaRecebidaEm ?? (rotinaAtual?.gatilho.tipo === "chamada" ? rotinaAtual.ultimaEm : null);

  return (
    <div className="tb-rot-gatilho">
      <div className="tb-rot-gatilho-grade" role="radiogroup" aria-label="Como a rotina começa">
        {CARTAO_GATILHO.map(({ tipo, titulo, resumo, Icone }) => {
          const ativo = gatilho.tipo === tipo;
          return (
            <button
              key={tipo}
              type="button"
              role="radio"
              aria-checked={ativo}
              className={["tb-rot-gatilho-card", ativo ? "tb-rot-gatilho-card--ativo" : ""].join(" ")}
              onClick={() => escolheuTipo(tipo)}
            >
              <span className="tb-rot-gatilho-card__ic" aria-hidden="true">
                <Icone size={17} />
              </span>
              <span className="tb-rot-gatilho-card__titulo">{titulo}</span>
              <span className="tb-rot-gatilho-card__resumo">{resumo}</span>
            </button>
          );
        })}
      </div>

      {gatilho.tipo === "horario" && (
        <ModalRotinaHorario cron={cron} fuso={fuso} frase={fraseHorario} aoMudar={aoMudarHorario} />
      )}

      {gatilho.tipo === "email" && <ModalRotinaEmail gatilho={gatilho} aoMudarGatilho={aoMudarGatilho} />}

      {gatilho.tipo === "chamada" && (
        <div className="tb-rot-chamada">
          {rotinaAtual && rotinaAtual.gatilho.tipo === "chamada" ? (
            <>
              <div className="tb-rot-campo-bloco">
                <span className="tb-rot-rotulo">Endereço secreto desta rotina</span>
                <div className="tb-rot-chamada__url-linha">
                  <code className="tb-rot-chamada__url">
                    {enderecoChamadaVisivel ?? `${typeof location !== "undefined" ? location.origin : ""}${base()}/gatilhos/••••••••••••••••`}
                  </code>
                  {enderecoChamadaVisivel ? (
                    <Botao
                      variante="contorno"
                      tamanho="sm"
                      icone={copiou === "url" ? <Check size={13} /> : <Copy size={13} />}
                      onClick={() => copiar(enderecoChamadaVisivel, "url")}
                    >
                      {copiou === "url" ? "Copiado" : "Copiar"}
                    </Botao>
                  ) : (
                    <Botao
                      variante="contorno"
                      tamanho="sm"
                      disabled={regenerandoChamada}
                      icone={<RefreshCw size={13} />}
                      onClick={aoRegenerarChamada}
                    >
                      {regenerandoChamada ? "Gerando…" : "Gerar novo"}
                    </Botao>
                  )}
                </div>
                <span className="tb-rot-sub">
                  {enderecoChamadaVisivel
                    ? "Este endereço aparece só agora. Guarde em lugar seguro; se perder, gere um novo."
                    : "O código fica guardado só como assinatura. Gere um novo se precisar copiar de novo."}
                </span>
              </div>

              <div className="tb-rot-campo-bloco">
                <div className="tb-rot-exemplo-topo">
                  <span className="tb-rot-rotulo">Exemplo pronto</span>
                  <button
                    type="button"
                    className="tb-rot-link-acao"
                    onClick={() => copiar(comandoCurl, "curl")}
                  >
                    {copiou === "curl" ? "Copiado" : "Copiar exemplo"}
                  </button>
                </div>
                <pre className="tb-rot-codigo">{comandoCurl}</pre>
              </div>

              <div
                className={["tb-rot-chamada__sinal", primeiraChamada ? "tb-rot-chamada__sinal--ok" : ""].join(" ")}
                aria-live="polite"
              >
                <span className="tb-rot-chamada__ponto" aria-hidden="true" />
                <span>
                  {primeiraChamada
                    ? `Chamada recebida às ${formatarHoraRecebida(primeiraChamada)}`
                    : "Esperando a primeira chamada…"}
                </span>
              </div>
            </>
          ) : (
            <div className="tb-rot-aviso-suave">
              Ao criar a rotina, o Timobot gera um endereço secreto único para você colar no Make, Zapier, CRM ou formulário.
            </div>
          )}
        </div>
      )}

      {gatilho.tipo === "canal" && <ModalRotinaCanal gatilho={gatilho} aoMudarGatilho={aoMudarGatilho} />}

      {gatilho.tipo === "rotina" && (
        <div className="tb-rot-subform">
          <div className="tb-rot-campo-bloco">
            <span className="tb-rot-rotulo">Rodar logo depois de</span>
            {opcoesRotina.length > 0 ? (
              <Selecao
                valor={gatilho.rotinaId}
                opcoes={opcoesRotina}
                placeholder="Escolha uma rotina"
                rotulo="Rotina que dispara esta"
                aoMudar={(rotinaId) => aoMudarGatilho({ tipo: "rotina", rotinaId })}
              />
            ) : (
              <div className="tb-rot-aviso-suave">
                Ainda não há outra rotina disponível para encadear sem formar círculo. Crie outra rotina primeiro.
              </div>
            )}
            <span className="tb-rot-sub">Só dispara quando a rotina anterior termina bem.</span>
          </div>
        </div>
      )}

      {gatilho.tipo === "arquivo" && (
        <div className="tb-rot-subform">
          <div className="tb-rot-campo-bloco">
            <label className="tb-rot-rotulo" htmlFor="tb-rot-arquivo-pasta">
              Pasta dentro do computador do bot (opcional)
            </label>
            <Campo
              id="tb-rot-arquivo-pasta"
              value={gatilho.pasta}
              placeholder="Ex.: relatorios/entradas (vazio = pasta inteira)"
              onChange={(e) => aoMudarGatilho({ tipo: "arquivo", pasta: e.target.value })}
            />
            <span className="tb-rot-sub">
              Espera 5 segundos de sossego e junta tudo num acionamento só. O que o próprio bot escrever não conta.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
