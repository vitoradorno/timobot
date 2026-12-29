import { useState } from "react";
import type { ServidorExterno } from "@comum/aplicativos";
import { Botao } from "@/componentes/Botao";
import { base } from "@/estado/rota";

export function Registro({ termo, aoEscolher }: { termo: string; aoEscolher: (item: ServidorExterno) => void }) {
  const [itens, definirItens] = useState<ServidorExterno[]>();
  const [erro, definirErro] = useState(false);
  const [buscando, definirBuscando] = useState(false);

  async function procurar() {
    definirErro(false);
    definirBuscando(true);
    try {
      const res = await fetch(`${base()}/api/conectores/registro?termo=${encodeURIComponent(termo)}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error();
      const lista: unknown = await res.json();
      if (!Array.isArray(lista)) throw new Error();
      definirItens(lista);
    } catch {
      definirErro(true);
    } finally {
      definirBuscando(false);
    }
  }

  return (
    <section className="tb-apps__secao" aria-live="polite">
      <p className="tb-apps__explica">
        Ao procurar fora, só o termo digitado sai desta instalação para o registro oficial de MCP.
      </p>
      {erro && <p className="tb-apps__erro-linha" role="alert">Não consegui consultar o registro. Tente de novo.</p>}
      {!itens && (
        <Botao disabled={buscando} onClick={() => void procurar()}>
          {buscando ? "Procurando…" : erro ? "Tentar de novo" : "Procurar em mais lugares"}
        </Botao>
      )}
      {itens?.length === 0 && <p>Nenhum servidor remoto encontrado. Tente outro nome.</p>}
      {itens?.map(item => (
        <button key={item.endereco} className="tb-apps__cartao-ponte" onClick={() => aoEscolher(item)}>
          <span className="tb-apps__cartao-ponte-texto">
            <strong>{item.nome}</strong>
            <span>{item.dominio} · Não conferimos este servidor. Confira o domínio antes de conectar.</span>
          </span>
          <span className="tb-cartao-app__selo tb-cartao-app__selo--ambar">Fora do nosso catálogo</span>
        </button>
      ))}
    </section>
  );
}
