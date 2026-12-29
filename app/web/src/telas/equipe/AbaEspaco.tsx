import { useState, type FormEvent } from "react";
import { Dialog } from "radix-ui";
import type { Espaco } from "@comum/contas";
import { Botao } from "@/componentes/Botao";
import { Cartao } from "@/componentes/Cartao";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { central } from "@/estado/central";
import { useConta, useEspacoAberto } from "@/estado/conta";
import { SeloDoEspaco } from "./AvatarPessoa";
import { NOME_DO_PAPEL, podeCuidar } from "./papeis";
import { CampoDeNome, Erro, EscolhaDeCor, Secao, useBusca } from "./pecas";

export function AbaEspaco() {
  const espaco = useEspacoAberto();
  return espaco && <DadosDoEspaco key={espaco.id} espaco={espaco} />;
}

function DadosDoEspaco({ espaco }: { espaco: Espaco }) {
  const cuida = podeCuidar(espaco.papel);
  const doTime = espaco.tipo === "time";
  const [erro, setErro] = useState<string | null>(null);
  const [janela, setJanela] = useState<"apagar" | "sair" | null>(null);
  const sairDoEspaco = useConta((s) => s.sairDoEspaco);
  const dono = espaco.papel === "dono";
  const { dados: pessoas } = useBusca(async () => (doTime && dono ? central.pessoas(espaco.id) : []), espaco.id);
  // O servidor não deixa um espaço sem dono: melhor dizer antes do clique.
  const unicoDono = dono && (pessoas === null || pessoas.filter((p) => p.papel === "dono").length < 2);

  const mudar = async (dados: { nome?: string; cor?: string }) => {
    await central.mudarEspaco(espaco.id, dados);
    useConta.setState((s) => ({
      inicio: s.inicio && { ...s.inicio, espacos: s.inicio.espacos.map((e) => (e.id === espaco.id ? { ...e, ...dados } : e)) },
    }));
  };
  const tentar = async (agir: () => Promise<unknown>) => {
    setErro(null);
    try {
      await agir();
    } catch (e) {
      setErro((e as Error).message);
    }
  };

  return (
    <div className="tb-config__secoes">
      <Secao titulo="Nome e cor">
        <Cartao className="tb-eq-perfil">
          <SeloDoEspaco nome={espaco.nome} cor={espaco.cor} tamanho={72} />
          <div className="tb-eq-perfil__campos">
            {cuida ? (
              <>
                <CampoDeNome valor={espaco.nome} rotulo="Nome do espaço" vazio="Dê um nome ao espaço." aoSalvar={(nome) => mudar({ nome })} />
                <EscolhaDeCor valor={espaco.cor} rotulo="Cor do espaço" aoMudar={(cor) => void tentar(() => mudar({ cor }))} />
              </>
            ) : (
              <>
                <strong className="tb-eq-perfil__nome">{espaco.nome}</strong>
                <span className="tb-eq-perfil__sub">Você é {NOME_DO_PAPEL[espaco.papel].toLowerCase()}. Quem administra muda o nome e a cor.</span>
              </>
            )}
            <Erro>{erro}</Erro>
          </div>
        </Cartao>
        {!doTime && <p className="tb-config__nota">Este é o seu espaço pessoal. Só você entra aqui.</p>}
      </Secao>

      {doTime && (
        <Secao titulo={dono ? "Sair ou apagar" : "Sair"}>
          <Cartao dividido>
            <LinhaDeAjuste
              titulo="Sair deste espaço"
              descricao={
                pessoas && unicoDono
                  ? pessoas.length > 1
                    ? "Você é o único dono. Dê esse papel a mais alguém em Equipe."
                    : "Só você está aqui. Para encerrar, apague o espaço."
                  : "Para voltar, você precisa de um convite novo."
              }
              controle={!unicoDono && <Botao onClick={() => setJanela("sair")}>Sair</Botao>}
            />
            {dono && (
              <LinhaDeAjuste
                titulo="Apagar o espaço"
                descricao="As conversas, os bots e os arquivos somem para todo mundo."
                controle={
                  <Botao variante="perigo" onClick={() => setJanela("apagar")}>
                    Apagar
                  </Botao>
                }
              />
            )}
          </Cartao>
        </Secao>
      )}

      {janela === "sair" && (
        <DialogoConfirmar
          titulo={`Sair de ${espaco.nome}?`}
          texto="Você deixa de ver as conversas e os bots daqui. Para voltar, precisa de um convite."
          acao="Sair"
          perigo
          aoConfirmar={() => void tentar(() => sairDoEspaco(espaco.id))}
          aoFechar={() => setJanela(null)}
        />
      )}
      {janela === "apagar" && <ApagarEspaco espaco={espaco} aoFechar={() => setJanela(null)} />}
    </div>
  );
}

function ApagarEspaco({ espaco, aoFechar }: { espaco: Espaco; aoFechar: () => void }) {
  const apagarEspaco = useConta((s) => s.apagarEspaco);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [apagando, setApagando] = useState(false);
  const confere = nome.trim() === espaco.nome;

  const apagar = async (e: FormEvent) => {
    e.preventDefault();
    if (!confere || apagando) return;
    setErro(null);
    setApagando(true);
    try {
      await apagarEspaco(espaco.id, espaco.nome);
    } catch (falhou) {
      setErro((falhou as Error).message);
      setApagando(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(aberto) => !aberto && !apagando && aoFechar()}>
      <Dialog.Portal>
        <Dialog.Overlay className="tb-modal__fundo tb-dialogo__fundo" />
        <Dialog.Content className="tb-dialogo tb-eq-apagar">
          <Dialog.Title className="tb-dialogo__titulo">Apagar este espaço?</Dialog.Title>
          <Dialog.Description className="tb-dialogo__texto">
            {espaco.pessoas === 1 ? "Só você está aqui." : `${espaco.pessoas} pessoas perdem o acesso.`} Para confirmar, escreva{" "}
            <strong>{espaco.nome}</strong>.
          </Dialog.Description>
          <form onSubmit={(e) => void apagar(e)}>
            <input
              autoFocus
              className="tb-dialogo__campo"
              aria-label="Nome do espaço, para confirmar"
              autoComplete="off"
              spellCheck={false}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
            />
            <Erro>{erro}</Erro>
            <div className="tb-dialogo__acoes">
              <Dialog.Close type="button" className="tb-dialogo__botao" disabled={apagando}>
                Cancelar
              </Dialog.Close>
              <button type="submit" className="tb-dialogo__botao tb-dialogo__botao--perigo" disabled={!confere || apagando} aria-busy={apagando}>
                {apagando ? "Apagando…" : "Apagar"}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
