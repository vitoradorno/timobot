import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import type { CartaoArquivos as Dados } from "@comum/computador";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Dica } from "@/componentes/Dica";
import { IconeItem } from "@/componentes/IconeItem";
import { useLoja } from "@/estado/loja";
import { formatarTamanho } from "@/estado/util";
import { apiComputador } from "@/telas/computador/api";
import { baixar } from "@/telas/computador/arquivos/baixar";
import { FolhaDoArquivo } from "@/telas/computador/arquivos/FolhaDoArquivo";
import "./CartaoArquivos.css";

type Item = Dados["itens"][number];

/** Mais que isto e a conversa vira só arquivo: o resto aparece quando a pessoa pede. */
const A_VISTA = 4;
const IMAGEM = /\.(png|jpe?g|gif|webp|svg|avif)$/i;

export function CartaoArquivos({ cartao, botId }: { cartao: Dados; botId: string | null }) {
  const [todos, setTodos] = useState(false);
  const { itens } = cartao;
  // O endereço para abrir e baixar vem na biblioteca, que nem sempre já foi carregada.
  const falta = useLoja((s) => !s.modoExemplo && itens.some((i) => !s.itensBiblioteca.some((g) => g.id === i.itemId)));
  useEffect(() => {
    if (falta && botId) void useLoja.getState().carregarBiblioteca(botId);
  }, [botId, falta]);

  if (!itens.length) return null;
  if (itens.length === 1) return <Arquivo item={itens[0]} sozinho />;
  const mostrar = todos || itens.length <= A_VISTA ? itens : itens.slice(0, A_VISTA);
  const faltam = itens.length - mostrar.length;
  return (
    <div className="tb-cartao-arquivos">
      <ul aria-label={`${itens.length} arquivos`}>
        {mostrar.map((item) => (
          <li key={item.itemId}>
            <Arquivo item={item} />
          </li>
        ))}
      </ul>
      {faltam > 0 && (
        <Botao variante="fantasma" tamanho="sm" onClick={() => setTodos(true)}>
          Mostrar mais {faltam}
        </Botao>
      )}
    </div>
  );
}

function Arquivo({ item, sozinho = false }: { item: Item; sozinho?: boolean }) {
  const guardado = useLoja((s) => s.itensBiblioteca.find((i) => i.id === item.itemId));
  const abrirVisorItem = useLoja((s) => s.abrirVisorItem);
  const [semMiniatura, setSemMiniatura] = useState(false);
  const abrir = () => abrirVisorItem(item.itemId);
  const baixarEste = () => guardado?.url && baixar(guardado.url, item.nome);

  return (
    <div className={sozinho ? "tb-arquivo tb-arquivo--sozinho" : "tb-arquivo"}>
      <button type="button" className={IMAGEM.test(item.nome) ? "tb-arquivo__miniatura tb-arquivo__miniatura--imagem" : "tb-arquivo__miniatura"} aria-label={`Abrir ${item.nome}`} onClick={abrir}>
        {semMiniatura ? (
          <FolhaDoArquivo nome={item.nome} tamanho={64} />
        ) : (
          <img src={apiComputador().miniaturaDoItem(item.itemId)} alt="" loading="lazy" draggable={false} onError={() => setSemMiniatura(true)} />
        )}
      </button>
      <div className="tb-arquivo__pe">
        {sozinho && (
          <span className="tb-arquivo__tipo">
            <IconeItem tipo={IMAGEM.test(item.nome) ? "imagem" : "arquivo"} nome={item.nome} tamanho={18} />
          </span>
        )}
        <span className="tb-arquivo__textos">
          <span className="tb-arquivo__nome" title={item.nome}>
            {item.nome}
          </span>
          <span className="tb-arquivo__tamanho">{formatarTamanho(item.tamanho)}</span>
        </span>
        {sozinho ? (
          <span className="tb-arquivo__acoes">
            <Botao tamanho="sm" disabled={!guardado?.url} onClick={baixarEste}>
              Baixar
            </Botao>
            <Botao tamanho="sm" variante="primario" disabled={!guardado} onClick={abrir}>
              Abrir
            </Botao>
          </span>
        ) : (
          <Dica texto="Baixar">
            <BotaoIcone rotulo={`Baixar ${item.nome}`} tamanho={28} disabled={!guardado?.url} onClick={baixarEste}>
              <Download size={15} />
            </BotaoIcone>
          </Dica>
        )}
      </div>
    </div>
  );
}
