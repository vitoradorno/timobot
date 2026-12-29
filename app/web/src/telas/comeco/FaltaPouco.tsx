import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, X } from "lucide-react";
import type { EtapaComeco } from "@comum/contas";
import { central } from "@/estado/central";
import { useConta, useEspacoAberto } from "@/estado/conta";
import { useLoja } from "@/estado/loja";
import { podeCuidar } from "@/telas/equipe/papeis";
import "./FaltaPouco.css";

const chaveDe = (contaId: string, espacoId: string) => `timobot.faltaPouco.${contaId}.${espacoId}`;

const foiFechado = (chave: string) => {
  try {
    return localStorage.getItem(chave) === "1";
  } catch {
    return false;
  }
};

/**
 * Cartão da lateral com o que ficou para depois nas boas-vindas. Olha o que existe de verdade, e não o que foi
 * clicado: feito em qualquer lugar do app, o item some. `children` é o cartão que espera a vez: dois empilhados
 * comeriam a lista de bots.
 */
export function FaltaPouco({ children }: { children?: ReactNode }) {
  const conta = useConta((s) => s.inicio?.conta ?? null);
  const espacos = useConta((s) => s.inicio?.espacos);
  const abrirEtapa = useConta((s) => s.abrirEtapa);
  const espaco = useEspacoAberto();
  const motores = useLoja((s) => s.motores);
  const quantosBots = useLoja((s) => s.bots.length);
  const chave = conta && espaco ? chaveDe(conta.id, espaco.id) : "";
  const [fechado, setFechado] = useState(() => foiFechado(chave));
  /** null: ainda perguntando */
  const [faltaComputador, setFaltaComputador] = useState<boolean | null>(null);
  const administra = conta?.administraInstalacao ?? false;

  useEffect(() => {
    if (!administra || fechado) return;
    let vale = true;
    central.computador().then(
      (c) => vale && setFaltaComputador(c.situacao === "falta_preparar" || c.situacao === "erro"),
      () => vale && setFaltaComputador(false),
    );
    return () => {
      vale = false;
    };
  }, [administra, fechado]);

  if (!conta || !espaco || fechado) return children;

  const cuida = podeCuidar(espaco.papel);
  const semIa = motores.length > 0 && !motores.some((m) => m.conectado);
  const semTime = espaco.tipo === "time" ? espaco.pessoas < 2 : !espacos?.some((e) => e.tipo === "time");
  const itens: Array<{ etapa: EtapaComeco; texto: string }> = [];
  if (cuida && semIa) itens.push({ etapa: "ia", texto: "Ligar uma IA" });
  if (quantosBots < 2) itens.push({ etapa: "bots", texto: "Chamar os primeiros bots" });
  if (faltaComputador) itens.push({ etapa: "computador", texto: "Preparar o computador" });
  if (cuida && semTime && administra) itens.push({ etapa: "convites", texto: "Convidar o time" });
  // Sem a resposta do servidor, nenhum dos dois: um cartão trocado pelo outro no meio da leitura é pior.
  if (itens.length === 0) return administra && faltaComputador === null ? null : children;

  const fechar = () => {
    try {
      localStorage.setItem(chave, "1");
    } catch {
      // Sem lugar para guardar, o cartão volta da próxima vez.
    }
    setFechado(true);
  };

  return (
    <section className="tb-falta" aria-label="Falta pouco">
      <header>
        <strong>Falta pouco</strong>
        <button type="button" className="tb-falta__fechar" aria-label="Fechar Falta pouco" onClick={fechar}>
          <X size={15} />
        </button>
      </header>
      <ul>
        {itens.map((i) => (
          <li key={i.etapa}>
            <button type="button" onClick={() => abrirEtapa(i.etapa)}>
              <span>{i.texto}</span>
              <ChevronRight size={15} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
