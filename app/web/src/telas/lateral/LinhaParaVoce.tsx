import { Inbox } from "lucide-react";
import { ehPedido } from "@comum/paravoce";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Dica } from "@/componentes/Dica";
import { useLoja } from "@/estado/loja";
import { abrirParaVoce, useNaPagina, useParaVoce } from "@/estado/paravoce";
import "./LinhaParaVoce.css";

export function LinhaParaVoce({ trilho = false }: { trilho?: boolean }) {
  const ativa = useNaPagina();
  const { itens, avisos, pedidos } = useParaVoce();
  const bots = useLoja((s) => s.bots);
  const ids = new Set(itens.filter((i) => ehPedido(i.tipo)).map((i) => i.botId));
  const esperando = bots.filter((b) => ids.has(b.id));
  const primeiro = esperando[0]?.nome.split(" ")[0];
  const frase = !primeiro ? "Para você" : esperando.length === 1 ? `${primeiro} espera você`
    : `${primeiro} e mais ${esperando.length - 1} esperam você`;
  const nome = ["Para você", pedidos && frase, avisos && "Há novidades"].filter(Boolean).join(". ");
  const linha = <button type="button" className="tb-para-linha" onClick={abrirParaVoce}
    aria-current={ativa ? "page" : undefined} aria-label={nome}>
    <span className="tb-para-linha__rostos" aria-hidden="true">
      {esperando.length ? esperando.slice(0, trilho ? 1 : 3).map((b) =>
        <AvatarBot key={b.id} forma={b.forma} cor={b.cor} tamanho={trilho ? 32 : 24} humor="esperando" />)
        : <Inbox size={20} strokeWidth={1.7} />}
    </span>
    {!trilho && <span className="tb-para-linha__texto">{frase}</span>}
    {avisos > 0 && <span className="tb-linha-bot__ponto" />}
  </button>;
  return trilho ? <Dica lado="right" texto={nome}>{linha}</Dica> : linha;
}
