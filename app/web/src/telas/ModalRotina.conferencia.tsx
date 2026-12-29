import { useEffect, useRef } from "react";
import { FlaskConical } from "lucide-react";
import type { Conferencia, ResultadoTesteConferencia } from "@comum/rotina";
import { Botao } from "@/componentes/Botao";
import { Campo } from "@/componentes/Campo";
import { Chave } from "@/componentes/Chave";
import { Segmentado } from "@/componentes/Segmentado";

interface Props {
  ativa: boolean;
  tipo: Conferencia["tipo"];
  valor: string;
  testando: boolean;
  resultado: ResultadoTesteConferencia | null;
  aoAlternar: (v: boolean) => void;
  aoMudarTipo: (t: Conferencia["tipo"]) => void;
  aoMudarValor: (v: string) => void;
  aoTestar: () => void;
}

export function ModalRotinaConferencia({
  ativa,
  tipo,
  valor,
  testando,
  resultado,
  aoAlternar,
  aoMudarTipo,
  aoMudarValor,
  aoTestar,
}: Props) {
  const refRes = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (resultado) {
      refRes.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [resultado]);

  return (
    <div className="tb-rot-bloco tb-rot-conf">
      <div className="tb-rot-conf__topo">
        <div>
          <div className="tb-rot-conf__titulo">Conferir antes, sem gastar IA</div>
          <div className="tb-rot-sub">
            Olha uma página ou comando de graça; a IA só acorda quando o resultado mudar.
          </div>
        </div>
        <Chave ligada={ativa} rotulo="Conferir antes sem gastar IA" aoMudar={aoAlternar} />
      </div>

      {ativa && (
        <div className="tb-rot-conf__corpo">
          <Segmentado
            variante="caixa"
            valor={tipo}
            aoMudar={aoMudarTipo}
            opcoes={[
              { valor: "pagina", rotulo: "Página na web" },
              { valor: "comando", rotulo: "Comando no computador" },
            ]}
          />

          <div className="tb-rot-conf__entrada">
            <Campo
              aria-label={tipo === "pagina" ? "Endereço da página" : "Comando de conferência"}
              className={tipo === "comando" ? "tb-rot-mono" : ""}
              value={valor}
              placeholder={tipo === "pagina" ? "https://exemplo.com.br/status" : "python3 conferir_novos.py"}
              onChange={(e) => aoMudarValor(e.target.value)}
            />
            <Botao
              variante="contorno"
              disabled={testando}
              icone={<FlaskConical size={14} />}
              onClick={aoTestar}
            >
              {testando ? "Testando..." : "Testar conferência"}
            </Botao>
          </div>

          {resultado && (
            <div
              ref={refRes}
              className={["tb-rot-conf__res", resultado.situacao === "erro" ? "tb-rot-conf__res--erro" : ""].join(" ")}
              aria-live="polite"
            >
              <div className="tb-rot-conf__res-topo">
                <strong>
                  {resultado.situacao === "novidade"
                    ? "Encontrou novidade"
                    : resultado.situacao === "sem_novidade"
                      ? "Sem novidade desde a última vez"
                      : resultado.situacao === "vazio"
                        ? "Saída vazia (não acordaria a IA)"
                        : "Falhou na conferência"}
                </strong>
                <span className="tb-rot-sub">{resultado.duracaoMs} ms</span>
              </div>
              {resultado.erro ? (
                <div className="tb-rot-erro-texto">{resultado.erro}</div>
              ) : resultado.diferenca || resultado.texto ? (
                <pre className="tb-rot-codigo tb-rot-codigo--curto">{resultado.diferenca ?? resultado.texto}</pre>
              ) : null}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
