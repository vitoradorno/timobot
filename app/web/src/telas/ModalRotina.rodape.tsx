import { Play, Trash2 } from "lucide-react";
import type { Rotina } from "@comum/tipos";
import { Botao } from "@/componentes/Botao";

interface Props {
  ehNova: boolean;
  rotinaAtual: Rotina | null;
  temRotinasNoBot: boolean;
  temAlteracao: boolean;
  salvando: boolean;
  executandoAgora: boolean;
  confirmarExcluir: boolean;
  aoPedirExcluir: () => void;
  aoCancelarExcluir: () => void;
  aoConfirmarExcluir: () => void;
  aoCancelarNova: () => void;
  aoExecutarAgora: () => void;
  aoSalvar: () => void;
}

export function ModalRotinaRodape({
  ehNova,
  rotinaAtual,
  temRotinasNoBot,
  temAlteracao,
  salvando,
  executandoAgora,
  confirmarExcluir,
  aoPedirExcluir,
  aoCancelarExcluir,
  aoConfirmarExcluir,
  aoCancelarNova,
  aoExecutarAgora,
  aoSalvar,
}: Props) {
  return (
    <footer className="tb-rot-rodape">
      <div className="tb-rot-rodape__esq">
        {rotinaAtual &&
          (confirmarExcluir ? (
            <div className="tb-rot-confirmar-excluir">
              <Botao variante="perigo" tamanho="sm" onClick={aoConfirmarExcluir}>
                Confirmar exclusão
              </Botao>
              <Botao variante="fantasma" tamanho="sm" onClick={aoCancelarExcluir}>
                Cancelar
              </Botao>
            </div>
          ) : (
            <Botao variante="perigo" icone={<Trash2 size={14} />} onClick={aoPedirExcluir}>
              Excluir
            </Botao>
          ))}
      </div>

      <div className="tb-rot-rodape__dir">
        {ehNova ? (
          <>
            <Botao variante="contorno" onClick={aoCancelarNova}>
              {temRotinasNoBot ? "Voltar" : "Cancelar"}
            </Botao>
            <Botao variante="primario" disabled={salvando} onClick={aoSalvar}>
              {salvando ? "Criando..." : "Criar rotina"}
            </Botao>
          </>
        ) : (
          <>
            <Botao
              variante={temAlteracao ? "contorno" : "primario"}
              disabled={executandoAgora}
              icone={<Play size={13} />}
              onClick={aoExecutarAgora}
            >
              {executandoAgora ? "Executando..." : "Executar agora"}
            </Botao>
            {temAlteracao && (
              <Botao variante="primario" disabled={salvando} onClick={aoSalvar}>
                {salvando ? "Salvando..." : "Salvar"}
              </Botao>
            )}
          </>
        )}
      </div>
    </footer>
  );
}
