import { FileSpreadsheet, FileText, FileType2, Image as ImageIcon, Presentation } from "lucide-react";
import type { ItemBiblioteca } from "@comum/tipos";
import { formatoDoNome, type FormatoDeDocumento } from "@/estado/documento";

const DESENHO_DO_FORMATO: Record<FormatoDeDocumento, { Icone: typeof FileText; cor: string }> = {
  planilha: { Icone: FileSpreadsheet, cor: "var(--verde)" },
  documento: { Icone: FileText, cor: "var(--azul)" },
  apresentacao: { Icone: Presentation, cor: "var(--laranja)" },
  pdf: { Icone: FileType2, cor: "var(--vermelho)" },
  texto: { Icone: FileText, cor: "var(--texto-secundario)" },
};

/** Desenho de cada tipo de item da biblioteca. A página é uma folhinha com um gráfico colorido. */
export function IconeItem({ tipo, nome, tamanho = 16 }: { tipo: ItemBiblioteca["tipo"]; nome?: string; tamanho?: number }) {
  const formato = tipo === "arquivo" && nome ? formatoDoNome(nome) : null;
  if (formato) {
    const { Icone, cor } = DESENHO_DO_FORMATO[formato];
    return <Icone size={tamanho} color={cor} aria-hidden="true" />;
  }
  if (tipo === "imagem") return <ImageIcon size={tamanho} color="#8f5af2" aria-hidden="true" />;
  if (tipo === "arquivo") return <FileText size={tamanho} color="#f56a1f" aria-hidden="true" />;
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" aria-hidden="true" style={{ flex: "none" }}>
      <rect x="2.5" y="2.5" width="12" height="2.6" rx="1.3" fill="currentColor" opacity="0.28" />
      <rect x="2.5" y="7" width="7" height="2.6" rx="1.3" fill="currentColor" opacity="0.28" />
      <rect x="2.5" y="17" width="3.8" height="4.5" rx="1" fill="#03ca71" />
      <rect x="7.7" y="14.5" width="3.8" height="7" rx="1" fill="#ed9a00" />
      <rect x="12.9" y="11.5" width="3.8" height="10" rx="1" fill="#f56a1f" />
      <rect x="18.1" y="8" width="3.8" height="13.5" rx="1" fill="#1e84ff" />
    </svg>
  );
}
