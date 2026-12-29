import { useEffect } from "react";
import type { Gatilho } from "@comum/rotina";
import { Botao } from "@/componentes/Botao";
import { Campo } from "@/componentes/Campo";
import { Selecao } from "@/componentes/Selecao";
import { useCanais } from "@/estado/canais";
import { CANAIS_EXEMPLO } from "@/estado/fatias/rotinas";
import { useLoja } from "@/estado/loja";

type GatilhoCanal = Extract<Gatilho, { tipo: "canal" }>;

const NOME_DO_TIPO = { telegram: "Telegram", whatsapp: "WhatsApp" } as const;

/** Canais que a rotina pode escutar, iguais no formulário e na frase do topo. */
export function useCanaisDaRotina() {
  const exemplo = useLoja((s) => s.modoExemplo);
  const canais = useCanais((s) => s.canais);
  return exemplo ? CANAIS_EXEMPLO : canais;
}

export function ModalRotinaCanal({ gatilho, aoMudarGatilho }: { gatilho: GatilhoCanal; aoMudarGatilho: (g: Gatilho) => void }) {
  const exemplo = useLoja((s) => s.modoExemplo);
  const canais = useCanaisDaRotina();
  const { carregado, erro, semPermissao, carregar } = useCanais();
  const unico = canais.length === 1 ? canais[0].id : null;

  useEffect(() => {
    if (!exemplo) void carregar();
  }, [exemplo, carregar]);

  useEffect(() => {
    if (unico && !gatilho.canalId) aoMudarGatilho({ ...gatilho, canalId: unico });
  }, [unico, gatilho, aoMudarGatilho]);

  const escolha = () => {
    if (canais.length > 0) {
      return (
        <Selecao
          valor={gatilho.canalId}
          opcoes={canais.map((c) => ({ valor: c.id, rotulo: c.nome, descricao: NOME_DO_TIPO[c.tipo] }))}
          placeholder="Escolha um canal"
          rotulo="Canal que dispara esta rotina"
          aoMudar={(canalId) => aoMudarGatilho({ ...gatilho, canalId })}
        />
      );
    }
    if (semPermissao) return <div className="tb-rot-aviso-suave">Só quem administra o espaço escolhe o canal. Peça a essa pessoa para criar a rotina.</div>;
    if (erro) {
      return (
        <div className="tb-rot-aviso-suave">
          Não consegui carregar os canais. <Botao variante="contorno" tamanho="sm" onClick={() => void carregar()}>Tentar de novo</Botao>
        </div>
      );
    }
    if (!carregado) return <span className="tb-rot-sub" role="status">Carregando os canais…</span>;
    return <div className="tb-rot-aviso-suave">Nenhum canal ligado ainda. Ligue um em Configurações, Canais.</div>;
  };

  return (
    <div className="tb-rot-subform">
      <div className="tb-rot-campo-bloco">
        <span className="tb-rot-rotulo">Quando chegar mensagem em</span>
        {escolha()}
      </div>
      <div className="tb-rot-campo-bloco">
        <label className="tb-rot-rotulo" htmlFor="tb-rot-canal-filtro">
          Só quando a mensagem tiver (opcional)
        </label>
        <Campo
          id="tb-rot-canal-filtro"
          value={gatilho.contem ?? ""}
          placeholder="Ex.: orçamento"
          onChange={(e) => aoMudarGatilho({ ...gatilho, contem: e.target.value.trim() ? e.target.value : null })}
        />
        <span className="tb-rot-sub">Vazio vale qualquer mensagem.</span>
      </div>
    </div>
  );
}
