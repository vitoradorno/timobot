// "Saiu a versão X", o que mudou e "Atualizar agora". O servidor cai no meio da troca: a tela espera e recarrega.
import { useEffect, useRef, useState } from "react";
import type { EstadoDaVersao } from "@comum/instalacao";
import { Botao } from "@/componentes/Botao";
import { Campo } from "@/componentes/Campo";
import { Chave } from "@/componentes/Chave";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { instalacao } from "@/estado/instalacao";
import { vistoHa } from "../papeis";
import { Erro, Lista, Secao, useBusca } from "../pecas";
import { Comando } from "./pecas";
import "./endereco.css";

const DE_QUANTO_EM_QUANTO_MS = 3000;

export function CartaoVersao() {
  const busca = useBusca(instalacao.versao);
  const [erro, setErro] = useState<string | null>(null);
  const [pedindo, setPedindo] = useState(false);
  const [ocupados, setOcupados] = useState(0);
  const [reiniciando, setReiniciando] = useState(false);
  const { dados, trocar } = busca;
  const andando = dados?.andamento?.situacao === "andando";
  const versaoAberta = useRef<string | null>(null);
  if (dados && versaoAberta.current === null) versaoAberta.current = dados.atual;

  useEffect(() => {
    if (!andando) return;
    const relogio = window.setInterval(() => {
      instalacao.versao().then(
        (novo) => {
          setReiniciando(false);
          // A tela aberta é a da versão antiga: recarregar traz a nova.
          if (novo.atual !== versaoAberta.current) window.location.reload();
          else trocar(() => novo);
        },
        () => setReiniciando(true),
      );
    }, DE_QUANTO_EM_QUANTO_MS);
    return () => window.clearInterval(relogio);
  }, [andando, trocar]);

  const pedir = async (agir: () => Promise<EstadoDaVersao>) => {
    setErro(null);
    setPedindo(true);
    try {
      const novo = await agir();
      setOcupados(novo.ocupados ?? 0);
      trocar(() => novo);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setPedindo(false);
    }
  };

  return (
    <Secao titulo="Versão">
      <Lista busca={busca} linhas={2}>
        {(v) => (
          <>
            {andando ? (
              <div>
                <LinhaDeAjuste
                  titulo={`Atualizando para a ${v.andamento?.para || "versão nova"}`}
                  descricao={reiniciando ? "Reiniciando. Pode levar um minuto." : v.andamento?.texto}
                />
                <div className="tb-eq-andamento tb-end__indo" role="progressbar" aria-label="Atualização em andamento">
                  <i />
                </div>
              </div>
            ) : (
              <Situacao v={v} pedindo={pedindo} pedir={pedir} />
            )}
            {v.andamento && !andando && (
              <LinhaDeAjuste
                titulo={v.andamento.situacao === "feita" ? "Atualização pronta" : "A atualização não deu certo"}
                descricao={<span className="tb-end__notas">{v.andamento.texto}</span>}
              />
            )}
            {v.nova && !andando && (
              <div className="tb-end__mudou">
                <strong>O que mudou na {v.nova.versao}</strong>
                <div className="tb-end__notas" tabIndex={0} role="region" aria-label={`O que mudou na ${v.nova.versao}`}>
                  {v.nova.notas || "Sem notas nesta versão."}
                </div>
              </div>
            )}
            {!andando && <ComoAtualizar v={v} />}
            {v.falta === "chave" && <PedirChave ocupado={pedindo} guardar={(chave) => pedir(() => instalacao.ajustarVersao({ chave }))} />}
            {!v.seAtualiza && v.falta !== "repositorio" && (
              <LinhaDeAjuste
                titulo="Conferir uma vez por dia"
                descricao="Pergunta ao GitHub se saiu versão nova. Não manda nada sobre você."
                controle={
                  <Chave
                    ligada={v.procurar}
                    rotulo="Conferir uma vez por dia se saiu versão nova"
                    aoMudar={(procurar) => void pedir(() => instalacao.ajustarVersao({ procurar }))}
                  />
                }
              />
            )}
            {v.chaveGuardada && (
              <LinhaDeAjuste
                titulo="Chave do GitHub guardada"
                descricao="Fica cifrada nesta máquina."
                controle={
                  <Botao variante="fantasma" disabled={pedindo} onClick={() => void pedir(() => instalacao.ajustarVersao({ chave: null }))}>
                    Tirar
                  </Botao>
                }
              />
            )}
          </>
        )}
      </Lista>
      <Erro>{erro}</Erro>
      {ocupados > 0 && (
        <DialogoConfirmar
          titulo="Atualizar agora?"
          texto={`${ocupados === 1 ? "Um bot está trabalhando" : `${ocupados} bots estão trabalhando`}. A tarefa em andamento para no meio. Se puder esperar, volte daqui a pouco.`}
          acao="Atualizar"
          aoConfirmar={() => void pedir(() => instalacao.atualizar(true))}
          aoFechar={() => setOcupados(0)}
        />
      )}
    </Secao>
  );
}

function Situacao({ v, pedindo, pedir }: { v: EstadoDaVersao; pedindo: boolean; pedir: (agir: () => Promise<EstadoDaVersao>) => Promise<void> }) {
  if (v.seAtualiza) {
    return <LinhaDeAjuste titulo={`Timobot ${v.atual}`} descricao="O aplicativo de computador atualiza o Timobot para você." />;
  }
  if (v.nova) {
    return (
      <LinhaDeAjuste
        titulo={`Saiu a versão ${v.nova.versao}`}
        descricao={`Você usa a ${v.atual}.`}
        controle={
          v.modo === "clique" ? (
            <Botao variante="primario" disabled={pedindo} onClick={() => void pedir(() => instalacao.atualizar())}>
              Atualizar agora
            </Botao>
          ) : (
            v.modo === "aplicativo" &&
            v.pagina && (
              <Botao variante="primario" onClick={() => window.open(v.pagina!, "_blank", "noopener")}>
                Baixar
              </Botao>
            )
          )
        }
      />
    );
  }
  if (v.falta === "repositorio") return <LinhaDeAjuste titulo={`Timobot ${v.atual}`} descricao="Versões novas chegam como arquivo." />;
  return (
    <LinhaDeAjuste
      titulo={`Timobot ${v.atual}`}
      descricao={v.erro || !v.conferidaEm ? "Não sei se há versão nova." : `É a mais nova. Conferido ${vistoHa(v.conferidaEm)}.`}
      aviso={v.erro ?? undefined}
      controle={
        <Botao disabled={pedindo} onClick={() => void pedir(instalacao.procurarVersao)}>
          Conferir
        </Botao>
      }
    />
  );
}

/** Quando não há botão, a tela diz o comando. */
function ComoAtualizar({ v }: { v: EstadoDaVersao }) {
  if (v.modo === "aplicativo" && v.nova) {
    return (
      <div className="tb-end__voltar">
        <span>Baixe o instalador novo, saia do Timobot e abra o arquivo. As conversas continuam onde estão.</span>
      </div>
    );
  }
  const docker = v.modo === "docker" && v.nova;
  const arquivo = v.modo === "arquivo" || (v.modo === "clique" && v.falta !== null);
  if (!docker && !arquivo) return null;
  return (
    <div className="tb-end__voltar">
      <span>
        {docker
          ? "Para atualizar, rode na pasta do compose.yml:"
          : "Para atualizar, baixe o arquivo da versão nova e rode no terminal desta máquina:"}
      </span>
      <Comando texto={docker ? "docker compose pull && docker compose up -d" : "timobot atualizar timobot-NOVA.tgz"} />
    </div>
  );
}

function PedirChave({ ocupado, guardar }: { ocupado: boolean; guardar: (chave: string) => Promise<void> }) {
  const [chave, setChave] = useState("");
  return (
    <form
      className="tb-end__chave"
      onSubmit={(e) => {
        e.preventDefault();
        if (chave.trim()) void guardar(chave).then(() => setChave(""));
      }}
    >
      <label htmlFor="tb-chave-versao">
        Para conferir sozinho, cole uma chave só de leitura do GitHub. Ela fica cifrada nesta máquina.
      </label>
      <div>
        <Campo id="tb-chave-versao" type="password" autoComplete="off" spellCheck={false} value={chave} onChange={(e) => setChave(e.target.value)} />
        <Botao type="submit" disabled={ocupado || !chave.trim()}>
          Guardar
        </Botao>
      </div>
    </form>
  );
}
