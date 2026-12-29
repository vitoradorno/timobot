import { useEffect, useRef, useState } from "react";
import { FileSpreadsheet, Globe, SquareTerminal } from "lucide-react";
import { central } from "@/estado/central";
import { useCaixaAoVivo, type PropsDaEtapa } from "./Comeco";
import { useComeco } from "./estado";
import { Acoes, Pergunta } from "./Pergunta";

const O_QUE_FAZ = [
  { Icone: Globe, titulo: "Navega e entra em sites", texto: "Você vê a tela e pode assumir quando quiser." },
  { Icone: FileSpreadsheet, titulo: "Cria planilhas e documentos", texto: "Excel, Word, PowerPoint e PDF, prontos para baixar." },
  { Icone: SquareTerminal, titulo: "Roda programas", texto: "Num lugar isolado, longe dos seus arquivos e senhas." },
];

export function EtapaComputador({ palco, avancar, avulsa }: PropsDaEtapa) {
  const caixa = useComeco((s) => s.caixa);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  useCaixaAoVivo(true);

  const buscar = () => {
    setErro(null);
    central.computador().then(
      (c) => useComeco.setState({ caixa: c }),
      (e: Error) => setErro(e.message),
    );
  };
  useEffect(buscar, []);

  const preparava = useRef(false);
  const situacao = caixa?.situacao;
  useEffect(() => {
    if (situacao === "preparando") preparava.current = true;
    if (situacao === "pronta" && preparava.current) {
      preparava.current = false;
      palco.current?.comemorar();
    }
  }, [situacao, palco]);

  const preparar = async () => {
    setErro(null);
    setEnviando(true);
    try {
      useComeco.setState({ caixa: await central.prepararComputador() });
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  const seguir = () => void avancar();
  const fim = avulsa ? "Pronto" : "Continuar";
  return (
    <>
      <Pergunta titulo="Cada bot tem o próprio computador.">Ele liga quando precisa e dorme quando termina.</Pergunta>

      <ul className="tb-com__faz">
        {O_QUE_FAZ.map(({ Icone, titulo, texto }) => (
          <li key={titulo}>
            <Icone size={19} strokeWidth={1.6} />
            <span className="tb-com__ia-textos">
              <strong>{titulo}</strong>
              <span>{texto}</span>
            </span>
          </li>
        ))}
      </ul>

      {/* altura guardada: o recado muda, os botões ficam onde estão */}
      <div className="tb-com__preparo" aria-live="polite">
        {!caixa && !erro && <i className="tb-com__osso" style={{ width: "70%", height: 14 }} />}
        {erro && <p className="tb-com__erro">{erro}</p>}
        {!erro && situacao === "falta_preparar" && <p>Falta preparar esta máquina. Leva alguns minutos.</p>}
        {!erro && situacao === "preparando" && (
          <>
            <p>
              <strong>{caixa?.passo ?? "Preparando"}</strong>
              {caixa?.andamento != null && <span className="tb-com__por-cento">{Math.round(caixa.andamento * 100)}%</span>}
            </p>
            <p>Pode seguir. Isto continua sozinho.</p>
          </>
        )}
        {!erro && situacao === "pronta" && <p>{caixa?.texto || "Tudo pronto nesta máquina."}</p>}
        {!erro && situacao === "sem_docker" && (
          <p>
            Falta o Docker nesta máquina. Sem ele, os bots usam só um navegador. Instale quando quiser: o resto liga por aqui.
          </p>
        )}
        {!erro && situacao === "erro" && <p className="tb-com__erro">{caixa?.texto || "A preparação parou no meio."}</p>}
      </div>

      {situacao === "falta_preparar" && (
        <Acoes principal="Preparar o computador" enviando={enviando} rotuloEnviando="Começando" aoSeguir={() => void preparar()} pular={avulsa ? undefined : { texto: "Pular por enquanto", aoPular: seguir }} />
      )}
      {situacao === "erro" && (
        <Acoes principal="Tentar de novo" enviando={enviando} rotuloEnviando="Começando" aoSeguir={() => void preparar()} pular={avulsa ? undefined : { texto: "Pular por enquanto", aoPular: seguir }} />
      )}
      {situacao === "sem_docker" && <Acoes principal={fim} aoSeguir={seguir} pular={{ texto: "Já instalei, conferir", aoPular: buscar }} />}
      {(!situacao || situacao === "preparando" || situacao === "pronta") && (
        <Acoes principal={fim} aoSeguir={seguir} pular={erro ? { texto: "Conferir de novo", aoPular: buscar } : undefined} />
      )}
    </>
  );
}
