import { useState } from "react";
import { Dialog } from "radix-ui";
import { Download, FileText, X } from "lucide-react";
import type { Anexo } from "@comum/tipos";
import { ehDocumentoVisualizavel } from "@comum/documento";
import { VisorDeDocumento } from "@/componentes/documento/VisorDeDocumento";
import { IconeItem } from "@/componentes/IconeItem";
import { ehImagem, formatarTamanho } from "@/estado/util";
import "./Anexos.css";

function Ficha({ anexo }: { anexo: Anexo }) {
  return (
    <>
      {ehDocumentoVisualizavel(anexo.nome) ? <IconeItem tipo="arquivo" nome={anexo.nome} /> : <FileText size={16} />}
      <span className="tb-anexos__nome">{anexo.nome}</span>
      <span className="tb-anexos__tamanho">{formatarTamanho(anexo.tamanho)}</span>
    </>
  );
}

/**
 * Arquivos enviados numa mensagem: imagem vira miniatura que abre grande, documento abre no visor
 * e o resto vira uma ficha com nome e tamanho.
 */
export function AnexosDaMensagem({ anexos }: { anexos: Anexo[] }) {
  const [aberta, setAberta] = useState<Anexo | null>(null);
  const [documento, setDocumento] = useState<Anexo | null>(null);
  const imagens = anexos.filter(ehImagem);
  const outros = anexos.filter((a) => !ehImagem(a));

  return (
    <div className="tb-anexos">
      {imagens.length > 0 && (
        <div className={[
            "tb-anexos__imagens",
            imagens.length > 1 ? "tb-anexos__imagens--varias" : "",
            imagens.length === 2 || imagens.length === 4 ? "tb-anexos__imagens--duas" : "",
          ].filter(Boolean).join(" ")}>
          {imagens.map((a) => (
            <button key={a.id} type="button" className="tb-anexos__imagem" aria-label={`Abrir ${a.nome}`} onClick={() => setAberta(a)}>
              <img src={a.url} alt={a.nome} />
            </button>
          ))}
        </div>
      )}
      {outros.map((a) =>
        ehDocumentoVisualizavel(a.nome) ? (
          <button key={a.id} type="button" className="tb-anexos__arquivo" onClick={() => setDocumento(a)}>
            <Ficha anexo={a} />
          </button>
        ) : (
          <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" className="tb-anexos__arquivo">
            <Ficha anexo={a} />
          </a>
        ),
      )}

      <Dialog.Root open={!!documento} onOpenChange={(v) => !v && setDocumento(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="tb-ampliada__fundo" />
          <Dialog.Content className="tb-anexo-visor">
            <header className="tb-anexo-visor__topo">
              <Dialog.Title className="tb-anexo-visor__nome">{documento?.nome ?? "Documento"}</Dialog.Title>
              <Dialog.Description className="sr-only">Prévia do arquivo. Aperte Esc para fechar.</Dialog.Description>
              {documento && (
                <a href={documento.url} download={documento.nome} aria-label="Baixar arquivo">
                  <Download size={16} />
                </a>
              )}
              <Dialog.Close aria-label="Fechar">
                <X size={17} />
              </Dialog.Close>
            </header>
            <div className="tb-anexo-visor__corpo">
              {documento && (
                <VisorDeDocumento key={documento.id} origem={{ anexo: documento.id }} url={documento.url} nome={documento.nome} />
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={!!aberta} onOpenChange={(v) => !v && setAberta(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="tb-ampliada__fundo" />
          <Dialog.Content className="tb-ampliada" onClick={() => setAberta(null)}>
            <Dialog.Title className="sr-only">{aberta?.nome ?? "Imagem"}</Dialog.Title>
            <Dialog.Description className="sr-only">Imagem ampliada. Aperte Esc para fechar.</Dialog.Description>
            {aberta && <img src={aberta.url} alt={aberta.nome} onClick={(e) => e.stopPropagation()} />}
            <div className="tb-ampliada__acoes" onClick={(e) => e.stopPropagation()}>
              {aberta && (
                <a href={aberta.url} download={aberta.nome} aria-label="Baixar imagem">
                  <Download size={17} />
                </a>
              )}
              <Dialog.Close aria-label="Fechar">
                <X size={18} />
              </Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
