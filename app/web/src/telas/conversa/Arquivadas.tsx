/** As conversas guardadas de um bot, com busca. Abrir não traz de volta: escrever ou pedir, sim. */
import { useEffect, useMemo, useState } from "react";
import { MoreHorizontal, Search } from "lucide-react";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Menu } from "@/componentes/Menu";
import { Modal } from "@/componentes/Modal";
import { useLoja } from "@/estado/loja";
import { formatarSeparadorData } from "@/estado/util";
import { semAcento } from "@/telas/CampoMensagem.logica";
import { CampoDeNome, useMenuDaConversa } from "./MenuDaConversa";
import "./Abas.css";
import "./Conversas.css";

export function Arquivadas() {
  const botId = useLoja((s) => s.arquivadasDe);
  const nome = useLoja((s) => s.bots.find((b) => b.id === botId)?.nome ?? "");
  const fechar = () => useLoja.setState({ arquivadasDe: null });
  return (
    <Modal aberto={!!botId} aoMudarAberto={(v) => !v && fechar()} titulo="Conversas arquivadas" largura={520} altura={560}>
      {botId && <Lista botId={botId} nome={nome} fechar={fechar} />}
    </Modal>
  );
}

function Lista({ botId, nome, fechar }: { botId: string; nome: string; fechar: () => void }) {
  const conversas = useLoja((s) => s.conversas);
  const [busca, setBusca] = useState("");
  const [estado, setEstado] = useState<"buscando" | "pronto" | "erro">("buscando");
  const [vez, setVez] = useState(0);
  const [renomeando, setRenomeando] = useState<string | null>(null);
  const { itens, dialogos } = useMenuDaConversa(setRenomeando);

  useEffect(() => {
    setEstado("buscando");
    useLoja.getState().carregarArquivadas(botId).then(
      () => setEstado("pronto"),
      () => setEstado("erro"),
    );
  }, [botId, vez]);

  const todas = useMemo(
    () => conversas.filter((c) => c.botId === botId && c.arquivadaEm).sort((a, b) => b.arquivadaEm!.localeCompare(a.arquivadaEm!)),
    [conversas, botId],
  );
  const q = semAcento(busca.trim());
  const achadas = q ? todas.filter((c) => semAcento(c.titulo).includes(q)) : todas;

  const abrir = (id: string) => {
    fechar();
    void useLoja.getState().selecionarConversa(id);
  };

  return (
    <div className="tb-arquivadas">
      {todas.length > 0 && (
        <label className="tb-arquivadas__busca">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            data-foco=""
            autoFocus
            value={busca}
            placeholder="Procurar pelo nome"
            aria-label="Procurar nas conversas arquivadas"
            onChange={(e) => setBusca(e.target.value)}
          />
        </label>
      )}
      <div className="tb-arquivadas__rolagem rolavel">
        {estado === "buscando" && todas.length === 0 && <p className="tb-arquivadas__recado" role="status">Buscando…</p>}
        {estado === "erro" && (
          <div className="tb-arquivadas__recado" role="alert">
            <p>Não deu para buscar as arquivadas. Confira a conexão.</p>
            <Botao onClick={() => setVez((v) => v + 1)}>Tentar de novo</Botao>
          </div>
        )}
        {estado === "pronto" && todas.length === 0 && (
          <p className="tb-arquivadas__recado">Nada arquivado com {nome}. O que você arquivar aparece aqui.</p>
        )}
        {todas.length > 0 && achadas.length === 0 && <p className="tb-arquivadas__recado" role="status">Nenhuma com “{busca.trim()}”.</p>}
        <ul>
          {achadas.map((c) => (
            <li key={c.id} className="tb-arquivadas__linha">
              {renomeando === c.id ? (
                <CampoDeNome id={c.id} titulo={c.titulo} aoFechar={() => setRenomeando(null)} />
              ) : (
                <button type="button" className="tb-arquivadas__abrir" onClick={() => abrir(c.id)}>
                  <span>{c.titulo}</span>
                  <small>{formatarSeparadorData(c.ultima?.em ?? c.criadaEm)}</small>
                </button>
              )}
              <Botao tamanho="sm" onClick={() => void useLoja.getState().alterarConversa(c.id, { arquivada: false })}>
                Trazer de volta
              </Botao>
              <Menu
                alinhar="end"
                largura={220}
                gatilho={
                  <BotaoIcone rotulo={`Opções de ${c.titulo}`} tamanho={32}>
                    <MoreHorizontal size={16} />
                  </BotaoIcone>
                }
                itens={itens(c.id)}
              />
            </li>
          ))}
        </ul>
      </div>
      {dialogos}
    </div>
  );
}
