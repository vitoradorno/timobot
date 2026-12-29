import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Files } from "lucide-react";
import { Avatar, type AvatarRef } from "@/avatar/Avatar";
import { coresDoPersonagem, usarEscuro } from "@/avatar/tema";
import type { FormaId } from "@/avatar/formas";
import "./CampoMensagem.soltar.css";

interface Props {
  /** quem recebe; grupo não tem um personagem só */
  quem: { forma: FormaId; cor: string } | null;
  nome: string;
  aoSoltar: (arquivos: File[]) => void;
  /** o campo: a conversa em volta dele é quem aceita o arquivo */
  origem: React.RefObject<HTMLElement | null>;
}

const temArquivo = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");

/** Passar um arquivo sobre a conversa chama o personagem, que olha para ele e abre espaço. */
export function SoltarArquivo({ quem, nome, aoSoltar, origem }: Props) {
  const [alvo, setAlvo] = useState<HTMLElement | null>(null);
  const [aberto, setAberto] = useState(false);
  const [quantos, setQuantos] = useState(0);
  const avatar = useRef<AvatarRef>(null);
  const soltar = useRef(aoSoltar);
  soltar.current = aoSoltar;

  useEffect(() => {
    const el = origem.current;
    setAlvo(el?.closest<HTMLElement>("section") ?? el?.closest<HTMLElement>("aside") ?? el);
  }, [origem]);

  useEffect(() => {
    if (!alvo) return;
    // `stopPropagation`: este é o único lugar da conversa que trata arquivo solto.
    const entrar = (e: DragEvent) => {
      if (!temArquivo(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      setAberto(true);
      setQuantos(e.dataTransfer?.items.length ?? 1);
      avatar.current?.olharPara({ x: e.clientX, y: e.clientY });
    };
    const sair = (e: DragEvent) => {
      if (!temArquivo(e)) return;
      e.stopPropagation();
      if (!alvo.contains(e.relatedTarget as Node | null)) setAberto(false);
    };
    const receber = (e: DragEvent) => {
      if (!temArquivo(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setAberto(false);
      const arquivos = Array.from(e.dataTransfer?.files ?? []);
      if (arquivos.length) soltar.current(arquivos);
    };
    // Arquivo largado fora da conversa não pode fazer o navegador sair do app para abri-lo.
    const segurar = (e: DragEvent) => temArquivo(e) && e.preventDefault();
    const fechar = () => setAberto(false);
    alvo.addEventListener("dragenter", entrar);
    alvo.addEventListener("dragover", entrar);
    alvo.addEventListener("dragleave", sair);
    alvo.addEventListener("drop", receber);
    window.addEventListener("dragover", segurar);
    window.addEventListener("drop", segurar);
    window.addEventListener("dragend", fechar);
    return () => {
      alvo.removeEventListener("dragenter", entrar);
      alvo.removeEventListener("dragover", entrar);
      alvo.removeEventListener("dragleave", sair);
      alvo.removeEventListener("drop", receber);
      window.removeEventListener("dragover", segurar);
      window.removeEventListener("drop", segurar);
      window.removeEventListener("dragend", fechar);
    };
  }, [alvo]);

  if (!alvo || !aberto) return null;
  return createPortal(<Cartaz quem={quem} nome={nome} quantos={quantos} avatar={avatar} />, alvo);
}

export function Cartaz({
  quem,
  nome,
  quantos,
  avatar,
}: {
  quem: Props["quem"];
  nome: string;
  quantos: number;
  avatar: React.RefObject<AvatarRef | null>;
}) {
  const escuro = usarEscuro();
  const cores = coresDoPersonagem(quem?.cor ?? "preto", escuro);
  return (
    <div className="tb-arquivo-sobre" role="status">
      <div className="tb-arquivo-sobre__quadro">
        <span className="tb-arquivo-sobre__boneco" aria-hidden="true">
          {quem ? (
            <Avatar ref={avatar} forma={quem.forma} cor={cores.corpo} corOlho={cores.olho} humor="atento" tamanho={96} reage={false} />
          ) : (
            <Files size={40} strokeWidth={1.4} />
          )}
        </span>
        <p className="tb-arquivo-sobre__frase">
          Solte para mandar para {quem ? "" : "o grupo "}
          <strong>{nome}</strong>
        </p>
        <p className="tb-arquivo-sobre__nota">{quantos > 1 ? `${quantos} arquivos, até 25 MB cada` : "Até 25 MB"}</p>
      </div>
    </div>
  );
}
