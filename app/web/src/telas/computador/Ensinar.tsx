import { type FormEvent, useEffect, useRef, useState } from "react";
import { Check, GraduationCap, Trash2, X } from "lucide-react";
import type { Gravacao } from "@comum/computador";
import type { Bot } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import { Dica } from "@/componentes/Dica";
import { ErroApi } from "@/estado/api";
import { useComputador } from "@/estado/computador";
import { useLoja } from "@/estado/loja";
import { apiComputador, mudarResumo } from "./api";
import { relogio } from "./nomes";
import "./Ensinar.css";

const OLHAR_DE_NOVO_MS = 2000;

/** A pessoa faz a tarefa uma vez na tela, e o bot escreve o passo a passo dele. */
export function Ensinar({ bot, ligado, aoFechar }: { bot: Bot; ligado: boolean; aoFechar: () => void }) {
  const gravacao = useComputador((s) => s.gravacoes[bot.id]) ?? null;
  const { receberGravacao, assumir, soltar } = useComputador.getState();
  const [dandoNome, setDandoNome] = useState(false);
  const [descartando, setDescartando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const tentar = async (acao: () => Promise<void>) => {
    setOcupado(true);
    setErro(null);
    try {
      await acao();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu certo. Tente de novo.");
    }
    setOcupado(false);
  };

  useEffect(() => {
    if (!gravacao || (gravacao.estado !== "gravando" && gravacao.estado !== "escrevendo")) return;
    const vez = window.setInterval(() => {
      apiComputador()
        .verGravacao(gravacao.id)
        .then((g) => receberGravacao(bot.id, g))
        .catch((e: unknown) => {
          if (e instanceof ErroApi && e.status === 404) receberGravacao(bot.id, null);
        });
    }, OLHAR_DE_NOVO_MS);
    return () => window.clearInterval(vez);
  }, [bot.id, gravacao, receberGravacao]);

  const comecar = () =>
    void tentar(async () => {
      // Sem o controle não há o que gravar, e o motivo já apareceu num aviso.
      if (!(await assumir(bot.id))) return;
      receberGravacao(bot.id, await apiComputador().comecarGravacao(bot.id));
      mudarResumo(bot.id, { gravando: true });
    });

  const terminar = (nome: string, explicacao: string) =>
    void tentar(async () => {
      if (!gravacao) return;
      receberGravacao(bot.id, await apiComputador().pararGravacao(gravacao.id, { nome, explicacao }));
      mudarResumo(bot.id, { gravando: false });
      setDandoNome(false);
      await soltar(bot.id);
    });

  const descartar = () =>
    void tentar(async () => {
      if (gravacao) await apiComputador().descartarGravacao(gravacao.id);
      receberGravacao(bot.id, null);
      mudarResumo(bot.id, { gravando: false });
      await soltar(bot.id);
      aoFechar();
    });

  const sair = () => {
    if (gravacao && gravacao.estado === "gravando") return setDescartando(true);
    if (gravacao?.estado === "pronta" || gravacao?.estado === "erro") receberGravacao(bot.id, null);
    aoFechar();
  };

  return (
    <aside className="tb-pc-ensinar" aria-label="Ensinar uma tarefa">
      <header className="tb-pc-ensinar__topo">
        <span className="tb-pc-ensinar__titulo">
          {gravacao?.estado === "gravando" ? (
            <Tempo gravacao={gravacao} />
          ) : (
            <>
              <GraduationCap size={16} aria-hidden="true" />
              Ensinar uma tarefa
            </>
          )}
        </span>
        <Dica texto={gravacao?.estado === "gravando" ? "Descartar" : "Fechar"} lado="bottom">
          <BotaoIcone rotulo={gravacao?.estado === "gravando" ? "Descartar a gravação" : "Fechar"} tamanho={28} onClick={sair}>
            {gravacao?.estado === "gravando" ? <Trash2 size={15} /> : <X size={15} />}
          </BotaoIcone>
        </Dica>
      </header>

      {!gravacao ? (
        <Explicacao bot={bot} ligado={ligado} ocupado={ocupado} aoComecar={comecar} />
      ) : gravacao.estado === "gravando" ? (
        dandoNome ? (
          <DarNome gravacao={gravacao} ocupado={ocupado} aoVoltar={() => setDandoNome(false)} aoTerminar={terminar} />
        ) : (
          <>
            <Passos gravacao={gravacao} />
            <div className="tb-pc-ensinar__rodape">
              <p>O que você digita em campo de senha não é gravado.</p>
              <Botao variante="primario" larguraTotal disabled={!gravacao.passos.length} onClick={() => setDandoNome(true)}>
                Terminei
              </Botao>
            </div>
          </>
        )
      ) : (
        <Resultado
          bot={bot}
          gravacao={gravacao}
          aoFechar={sair}
          aoRecomecar={() => {
            receberGravacao(bot.id, null);
          }}
        />
      )}
      {erro && (
        <p className="tb-pc-ensinar__erro" role="alert">
          {erro}
        </p>
      )}
      {descartando && (
        <DialogoConfirmar
          titulo="Descartar o que você mostrou?"
          texto="Os passos anotados até aqui somem, e o bot não aprende esta tarefa."
          acao="Descartar"
          perigo
          aoConfirmar={descartar}
          aoFechar={() => setDescartando(false)}
        />
      )}
    </aside>
  );
}

function Explicacao({ bot, ligado, ocupado, aoComecar }: { bot: Bot; ligado: boolean; ocupado: boolean; aoComecar: () => void }) {
  return (
    <div className="tb-pc-ensinar__meio">
      <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={72} humor="atento" reage={false} />
      <h3>Faça uma vez, e {bot.nome} aprende</h3>
      <p>Você faz a tarefa na tela, do seu jeito. Cada passo é anotado e vira uma habilidade.</p>
      <p className="tb-pc-ensinar__senha">O que você digita em campo de senha não é gravado.</p>
      <Botao variante="primario" larguraTotal disabled={ocupado || !ligado} onClick={aoComecar}>
        Começar
      </Botao>
      {!ligado && <p className="tb-pc-ensinar__senha">Ligue o computador para começar.</p>}
    </div>
  );
}

function Tempo({ gravacao }: { gravacao: Gravacao }) {
  const [agora, setAgora] = useState(Date.now());
  useEffect(() => {
    const vez = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(vez);
  }, []);
  return (
    <>
      <span className="tb-pc-barra__gravando" aria-hidden="true" />
      Gravando
      <span className="tb-pc-ensinar__tempo">{relogio(Math.max(0, agora - Date.parse(gravacao.criadaEm)))}</span>
    </>
  );
}

function Passos({ gravacao }: { gravacao: Gravacao }) {
  const fim = useRef<HTMLLIElement>(null);
  const quantos = gravacao.passos.length;
  useEffect(() => {
    // Com chaves de propósito: no Chrome novo isto devolve uma promessa, que o React tentaria chamar ao desmontar.
    fim.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [quantos]);

  if (!quantos) {
    return (
      <div className="tb-pc-ensinar__meio">
        <p>Pode começar pela tela. Os passos aparecem aqui conforme você faz.</p>
      </div>
    );
  }
  return (
    <ol className="tb-pc-ensinar__passos rolavel" aria-label="Passos anotados" aria-live="polite">
      {gravacao.passos.map((p, i) => (
        <li key={p.em} ref={i === quantos - 1 ? fim : undefined}>
          <span className="tb-pc-ensinar__foto">
            {p.foto === null ? <span>{i + 1}</span> : <img src={apiComputador().fotoDaGravacao(gravacao.id, p.foto)} alt="" loading="lazy" draggable={false} />}
          </span>
          <span className="tb-pc-ensinar__frase">{p.texto}</span>
        </li>
      ))}
    </ol>
  );
}

interface PropsNome {
  gravacao: Gravacao;
  ocupado: boolean;
  aoVoltar: () => void;
  aoTerminar: (nome: string, explicacao: string) => void;
}

function DarNome({ gravacao, ocupado, aoVoltar, aoTerminar }: PropsNome) {
  const [nome, setNome] = useState(gravacao.nome);
  const [explicacao, setExplicacao] = useState("");
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (nome.trim()) aoTerminar(nome.trim(), explicacao.trim());
  };
  return (
    <form className="tb-pc-ensinar__form" onSubmit={enviar}>
      <label>
        <span>Nome da tarefa</span>
        <input autoFocus maxLength={80} placeholder="Baixar as vendas do mês" value={nome} onChange={(e) => setNome(e.target.value)} />
      </label>
      <label>
        <span>O que muda de uma vez para outra?</span>
        <textarea rows={4} maxLength={600} placeholder="O mês muda. O resto é sempre igual." value={explicacao} onChange={(e) => setExplicacao(e.target.value)} />
      </label>
      <div className="tb-pc-ensinar__botoes">
        <Botao variante="fantasma" onClick={aoVoltar}>
          Voltar
        </Botao>
        <Botao variante="primario" type="submit" disabled={ocupado || !nome.trim()}>
          Ensinar
        </Botao>
      </div>
    </form>
  );
}

interface PropsResultado {
  bot: Bot;
  gravacao: Gravacao;
  aoFechar: () => void;
  aoRecomecar: () => void;
}

function Resultado({ bot, gravacao, aoFechar, aoRecomecar }: PropsResultado) {
  const testar = () => {
    aoFechar();
    void useLoja.getState().enviarMensagem(`Faça agora a tarefa "${gravacao.nome}", do jeito que eu te mostrei.`, bot.id);
  };

  if (gravacao.estado === "escrevendo") {
    return (
      <div className="tb-pc-ensinar__meio" role="status">
        <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={72} humor="trabalhando" reage={false} />
        <h3>Escrevendo o passo a passo</h3>
        <p>
          {bot.nome} está lendo os {gravacao.passos.length} passos que você mostrou.
        </p>
      </div>
    );
  }
  if (gravacao.estado === "erro") {
    return (
      <div className="tb-pc-ensinar__meio" role="alert">
        <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={72} humor="triste" reage={false} />
        <h3>A tarefa não foi aprendida</h3>
        <p>{gravacao.erro ?? "Algo falhou ao escrever o passo a passo."}</p>
        <Botao variante="primario" larguraTotal onClick={aoRecomecar}>
          Mostrar de novo
        </Botao>
      </div>
    );
  }
  return (
    <div className="tb-pc-ensinar__meio" role="status">
      <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={72} humor="feliz" reage={false} />
      <h3>{bot.nome} aprendeu</h3>
      <span className="tb-pc-ensinar__aprendida">
        <Check size={14} aria-hidden="true" />
        <span>{gravacao.nome}</span>
      </span>
      <p>Ficou guardada nas habilidades. Um teste agora mostra se faltou algum detalhe.</p>
      <Botao variante="primario" larguraTotal onClick={testar}>
        Testar agora
      </Botao>
      <Botao
        variante="fantasma"
        larguraTotal
        onClick={() => {
          aoFechar();
          useComputador.getState().fecharVisor();
          useLoja.getState().abrirPaginaBot(bot.id, "conhecimento");
        }}
      >
        Ver o passo a passo
      </Botao>
    </div>
  );
}
