import { Download, FileText } from "lucide-react";
import type { ItemBiblioteca } from "@comum/tipos";
import { Botao } from "@/componentes/Botao";
import { VisorDeDocumento } from "@/componentes/documento/VisorDeDocumento";
import { nomeDoDocumento } from "@/estado/documento";

/** O que aparece no visor quando o item não é uma página: imagem, documento ou um arquivo sem prévia. */
export function CorpoDoArquivo({ item, aoBaixar }: { item: ItemBiblioteca; aoBaixar: () => void }) {
  if (item.tipo === "imagem" && item.url) {
    return (
      <div className="tb-visor__midia">
        <img src={item.url} alt={item.nome} />
      </div>
    );
  }

  const nome = nomeDoDocumento(item);
  if (nome && item.url) {
    return (
      <div className="tb-visor__documento">
        <VisorDeDocumento key={item.id} origem={{ item: item.id }} url={item.url} nome={nome} aoBaixar={aoBaixar} />
      </div>
    );
  }

  return (
    <div className="tb-visor__arquivo">
      <FileText size={40} color="var(--texto-terciario)" />
      <h2>{item.nome}</h2>
      <p>{item.descricao || "Arquivo salvo na biblioteca do bot."}</p>
      <Botao variante="primario" icone={<Download size={14} />} onClick={aoBaixar}>
        Baixar arquivo
      </Botao>
    </div>
  );
}
