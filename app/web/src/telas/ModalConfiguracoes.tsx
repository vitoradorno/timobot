import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Modal } from "@/componentes/Modal";
import { useConta } from "@/estado/conta";
import { useLoja } from "@/estado/loja";
// Antes das abas: o estilo de cada uma ajusta o comum.
import "./ajustes/comum.css";
import { ABAS, GRUPOS } from "./ajustes/indice";
import { alcanca, usePapel } from "./ajustes/papel";

export function ModalConfiguracoes() {
  const aba = useLoja((s) => s.modalConfiguracoes);
  const papel = usePapel();
  const administra = useConta((s) => s.inicio?.conta?.administraInstalacao ?? false);

  const corpoRef = useRef<HTMLDivElement>(null);
  const abaRef = useRef<HTMLButtonElement>(null);
  const [encolhido, setEncolhido] = useState(false);

  useEffect(() => {
    if (!aba) return;
    setEncolhido(false);
    corpoRef.current?.scrollTo({ top: 0 });
  }, [aba]);

  const visiveis = ABAS.filter((a) => alcanca(papel, a.papel) && (administra || !a.soAdministra));
  const grupos = GRUPOS.map((nome) => ({ nome, abas: visiveis.filter((a) => a.grupo === nome) })).filter(
    (g) => g.abas.length > 0,
  );
  // Endereço de uma aba que esta pessoa não vê: abre na primeira, em vez de uma janela vazia.
  const atual = aba === null ? undefined : (visiveis.find((a) => a.id === aba) ?? visiveis[0]);
  const tituloAtual = atual?.rotulo ?? "Configurações";

  // No celular as abas são uma faixa que rola de lado: a que está aberta precisa aparecer nela.
  useEffect(() => {
    abaRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [atual?.id]);

  return (
    <Modal
      aberto={aba !== null}
      aoMudarAberto={(v) => !v && useLoja.setState({ modalConfiguracoes: null })}
      titulo="Configurações"
      ocultarCabecalho
      largura={900}
      altura={700}
      semPadding
    >
      <div className="tb-config">
        <nav className="tb-config__nav" aria-label="Seções de configurações">
          <div className="tb-config__abas">
            {grupos.map((grupo) => (
              <div key={grupo.nome} role="group" aria-label={grupo.nome} className="tb-config__secao">
                <div className="tb-config__secao-titulo" aria-hidden="true">
                  {grupo.nome}
                </div>
                {grupo.abas.map(({ id, rotulo, icone: Icone }) => (
                  <button
                    key={id}
                    ref={atual?.id === id ? abaRef : undefined}
                    type="button"
                    className={["tb-config__aba", atual?.id === id ? "tb-config__aba--ativa" : ""].join(" ")}
                    onClick={() => useLoja.setState({ modalConfiguracoes: id })}
                  >
                    <span className="tb-config__aba-ic">
                      <Icone size={15} />
                    </span>
                    <span>{rotulo}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </nav>

        <div className="tb-config__painel">
          <div className={["tb-config__topo", encolhido ? "tb-config__topo--encolhido" : ""].join(" ")}>
            <span className="tb-config__topo-titulo">{tituloAtual}</span>
            <BotaoIcone
              rotulo="Fechar configurações"
              tamanho={30}
              className="tb-config__fechar"
              onClick={() => useLoja.setState({ modalConfiguracoes: null })}
            >
              <X size={16} />
            </BotaoIcone>
          </div>

          <div
            ref={corpoRef}
            className="tb-config__corpo rolavel"
            onScroll={(e) => setEncolhido(e.currentTarget.scrollTop > 28)}
          >
            <div className="tb-config__miolo">
              <h2 className="tb-config__h2">{tituloAtual}</h2>

              {atual && <atual.Componente />}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
