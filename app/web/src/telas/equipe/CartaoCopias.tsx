// Cópias de segurança: quando saiu a última, fazer uma agora e como voltar.
import { useState } from "react";
import type { CopiaGuardada, MotivoDaCopia } from "@comum/instalacao";
import { Botao } from "@/componentes/Botao";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { instalacao } from "@/estado/instalacao";
import { Comando } from "./endereco/pecas";
import { tamanhoEmDisco, vistoHa } from "./papeis";
import { Erro, Lista, Secao, useBusca } from "./pecas";
import "./endereco/endereco.css";

const MOTIVOS: Record<MotivoDaCopia, string> = {
  automatica: "De todo dia",
  manual: "Feita na hora",
  "antes-de-atualizar": "Antes de atualizar",
  "antes-de-restaurar": "Antes de restaurar",
};

const A_MOSTRA = 3;

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

export function CartaoCopias() {
  const busca = useBusca(instalacao.copias);
  const [copiando, setCopiando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [todas, setTodas] = useState(false);

  const copiar = async () => {
    setErro(null);
    setCopiando(true);
    try {
      const nova = await instalacao.fazerCopia();
      busca.trocar(() => nova);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setCopiando(false);
    }
  };

  return (
    <Secao titulo="Cópias de segurança">
      <Lista busca={busca} linhas={2}>
        {({ copias, erro: falha }) => (
          <>
            <LinhaDeAjuste
              titulo={copias.length ? `Última cópia ${vistoHa(copias[0].criadaEm)}` : "Nenhuma cópia ainda"}
              descricao="Sai uma sozinha todo dia, na hora mais quieta."
              aviso={falha ? `A última não saiu. ${falha}` : undefined}
              controle={
                <Botao disabled={copiando} onClick={() => void copiar()}>
                  {copiando ? "Copiando" : "Copiar agora"}
                </Botao>
              }
            />
            {(todas ? copias : copias.slice(0, A_MOSTRA)).map((c) => (
              <LinhaDaCopia key={c.arquivo} copia={c} />
            ))}
            {copias.length > A_MOSTRA && (
              <button type="button" className="tb-end__mais" aria-expanded={todas} onClick={() => setTodas(!todas)}>
                {todas ? "Mostrar menos" : `Ver as ${copias.length} cópias`}
              </button>
            )}
            {copias.length > 0 && (
              <div className="tb-end__voltar">
                <span>Para voltar uma cópia, rode no terminal desta máquina. O 1 é a mais nova.</span>
                <Comando texto="timobot copia restaurar 1" />
              </div>
            )}
          </>
        )}
      </Lista>
      <Erro>{erro}</Erro>
      {busca.dados && (
        <p className="tb-config__nota">
          Ficam em <code className="tb-end__pasta">{busca.dados.pasta}</code>, nesta mesma máquina. Leve uma para fora de vez em quando. Ela
          abre o cofre, então guarde como uma senha.
        </p>
      )}
    </Secao>
  );
}

function LinhaDaCopia({ copia }: { copia: CopiaGuardada }) {
  return (
    <div className="tb-end__copia" title={copia.arquivo}>
      <span>{quando(copia.criadaEm)}</span>
      <span>
        {MOTIVOS[copia.motivo]}
        {copia.comSenha ? ", com senha" : ""}
      </span>
      <span>{tamanhoEmDisco(copia.tamanho)}</span>
    </div>
  );
}
