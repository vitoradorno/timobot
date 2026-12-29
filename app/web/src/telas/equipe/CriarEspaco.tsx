import { useState, type FormEvent } from "react";
import { Dialog } from "radix-ui";
import { useConta } from "@/estado/conta";
import { irPara } from "@/estado/rota";
import { corDeEspacoNovo } from "./cores";
import { Erro } from "./pecas";
import "@/componentes/Dialogo.css";
import "@/componentes/Modal.css";

/** Pede só o nome. Criou, já abre nele. */
export function CriarEspaco({ aoFechar }: { aoFechar: () => void }) {
  const criarEspaco = useConta((s) => s.criarEspaco);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);

  const criar = async (e: FormEvent) => {
    e.preventDefault();
    if (criando || !nome.trim()) return;
    setErro(null);
    setCriando(true);
    try {
      const espacoId = await criarEspaco(nome.trim(), corDeEspacoNovo(nome));
      aoFechar();
      irPara({ tela: "espaco", espacoId, conversaId: null });
    } catch (falhou) {
      setErro((falhou as Error).message);
      setCriando(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(aberto) => !aberto && !criando && aoFechar()}>
      <Dialog.Portal>
        <Dialog.Overlay className="tb-modal__fundo tb-dialogo__fundo" />
        <Dialog.Content className="tb-dialogo">
          <Dialog.Title className="tb-dialogo__titulo">Criar espaço do time</Dialog.Title>
          <Dialog.Description className="tb-dialogo__texto">Conversas, bots e arquivos que o time todo vê.</Dialog.Description>
          <form onSubmit={(e) => void criar(e)}>
            <input
              autoFocus
              className="tb-dialogo__campo"
              aria-label="Nome do espaço"
              placeholder="O nome da empresa ou da equipe"
              autoComplete="organization"
              maxLength={80}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
            />
            <Erro>{erro}</Erro>
            <div className="tb-dialogo__acoes">
              <Dialog.Close type="button" className="tb-dialogo__botao" disabled={criando}>
                Cancelar
              </Dialog.Close>
              <button type="submit" className="tb-dialogo__botao tb-dialogo__botao--forte" disabled={!nome.trim() || criando} aria-busy={criando}>
                {criando ? "Criando…" : "Criar"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
