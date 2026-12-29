import { Check, RotateCw, X } from "lucide-react";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Dica } from "@/componentes/Dica";
import { formatarTamanho } from "@/estado/util";
import { useEnvios } from "./filaDeEnvios";

/** Arquivos subindo, um por linha, no pé da lista. */
export function Envios({ botId }: { botId: string }) {
  const todos = useEnvios((s) => s.envios);
  const { tirar, tentarDeNovo } = useEnvios.getState();
  const envios = todos.filter((e) => e.botId === botId);
  if (!envios.length) return null;
  const faltam = envios.filter((e) => e.estado === "enviando" || e.estado === "esperando").length;

  return (
    <div className="tb-pc-envios" role="group" aria-label="Arquivos sendo enviados">
      <p className="sr-only" role="status">
        {faltam ? `Enviando ${faltam} ${faltam === 1 ? "arquivo" : "arquivos"}` : "Envio terminado"}
      </p>
      <ul>
        {envios.map((e) => {
          const porcento = Math.round(e.andamento * 100);
          return (
            <li key={e.id} className={`tb-pc-envios__linha tb-pc-envios__linha--${e.estado}`}>
              <span className="tb-pc-envios__nome" title={e.nome}>
                {e.nome}
              </span>
              <span className="tb-pc-envios__quanto" title={e.erro ?? undefined}>
                {e.estado === "erro" ? e.erro : e.estado === "pronto" ? "Guardado" : e.estado === "esperando" ? "Na fila" : `${porcento}% de ${formatarTamanho(e.tamanho)}`}
              </span>
              {e.estado === "erro" && (
                <Dica texto="Tentar de novo">
                  <BotaoIcone rotulo={`Tentar enviar ${e.nome} de novo`} tamanho={24} onClick={() => tentarDeNovo(e.id)}>
                    <RotateCw size={13} />
                  </BotaoIcone>
                </Dica>
              )}
              {e.estado === "pronto" ? (
                <Check size={15} className="tb-pc-envios__pronto" aria-hidden="true" />
              ) : (
                <Dica texto={e.estado === "erro" ? "Tirar da lista" : "Cancelar"}>
                  <BotaoIcone rotulo={e.estado === "erro" ? `Tirar ${e.nome} da lista` : `Cancelar o envio de ${e.nome}`} tamanho={24} onClick={() => tirar(e.id)}>
                    <X size={13} />
                  </BotaoIcone>
                </Dica>
              )}
              {e.estado === "enviando" && (
                <span className="tb-pc-envios__trilho" role="progressbar" aria-label={e.nome} aria-valuemin={0} aria-valuemax={100} aria-valuenow={porcento}>
                  <i style={{ width: `${porcento}%` }} />
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
