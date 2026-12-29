import { useState, type ReactNode } from "react";
import { Check, Ellipsis, ExternalLink, KeyRound, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { PROVEDORES_IA } from "@comum/ia";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { DialogoTexto } from "@/componentes/Dialogo";
import { Menu } from "@/componentes/Menu";
import { api } from "@/estado/api";
import { mudarChave, testarChave } from "@/estado/ia";
import { useLoja } from "@/estado/loja";
import { EntrarComGoogle } from "@/telas/comeco/EntrarComGoogle";
import "@/telas/comeco/Comeco.css";
import { CampoDeChave } from "./CampoDeChave";
import { EscolherIa } from "./EscolherIa";
import { escolhaDaFonte, quandoVolta, type EstadoDaFonte, type Fonte } from "./regras";
import "./CartaoFonte.css";

const ESTADOS: Record<EstadoDaFonte, { rotulo: string; tom: "bom" | "atencao" | "erro" | "calmo" }> = {
  pronta: { rotulo: "Pronta", tom: "bom" },
  acabou: { rotulo: "No limite", tom: "atencao" },
  recusada: { rotulo: "Recusada", tom: "erro" },
  sem_credito: { rotulo: "Sem crédito", tom: "erro" },
  fora_do_ar: { rotulo: "Fora do ar", tom: "atencao" },
  nao_testada: { rotulo: "Não testada", tom: "calmo" },
  falta_entrar: { rotulo: "Falta entrar", tom: "calmo" },
  nao_instalada: { rotulo: "Não instalada", tom: "calmo" },
};

/** Para quando o servidor não mandou o motivo. */
const MOTIVOS: Partial<Record<EstadoDaFonte, string>> = {
  recusada: "O serviço não aceita mais esta chave. Ela pode ter sido apagada ou trocada.",
  sem_credito: "O crédito desta conta acabou. Coloque mais e teste de novo.",
  fora_do_ar: "O serviço não respondeu. Costuma voltar sozinho em alguns minutos.",
  nao_testada: "Ainda não deu para testar esta chave.",
  falta_entrar: "Falta entrar na conta.",
};

interface Props {
  fonte: Fonte;
  /** quantos bots usam esta IA agora */
  bots: number;
  principal?: boolean;
  podeMudar: boolean;
  aoUsarNosBots?: () => Promise<void>;
  aoMudarModelo: (modelo: string) => Promise<void>;
  aoTirar: () => void;
}

export function CartaoFonte({ fonte, bots, principal = false, podeMudar, aoUsarNosBots, aoMudarModelo, aoTirar }: Props) {
  const [fazendo, setFazendo] = useState<"testando" | "abrindo" | null>(null);
  const [aberto, setAberto] = useState<"trocar" | "nome" | null>(null);
  const [google, setGoogle] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const atualizarMotores = useLoja((s) => s.atualizarMotores);
  const { chave } = fonte;
  const estado = ESTADOS[fonte.estado];
  const provedor = PROVEDORES_IA.find((p) => p.id === chave?.provedor);

  const tentar = async (o: typeof fazendo, f: () => Promise<unknown>) => {
    setErro(null);
    setFazendo(o);
    try {
      await f();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu certo. Tente de novo.");
    } finally {
      setFazendo(null);
    }
  };
  const testar = () => void tentar("testando", () => (chave ? testarChave(chave.id) : atualizarMotores()));
  const entrar = () =>
    void tentar("abrindo", async () => {
      const r = await api.entrarNoMotor(fonte.motor);
      if ("endereco" in r) setGoogle(r.endereco);
      else await atualizarMotores();
    });

  const botaoTestar = (
    <Botao key="testar" variante="contorno" aria-disabled={fazendo !== null} onClick={() => !fazendo && testar()}>
      {/* As duas frases ocupam o mesmo lugar: o botão não muda de largura enquanto testa. */}
      <span className="tb-fonte__duas">
        <span aria-hidden={fazendo === "testando"}>{chave ? "Testar de novo" : "Conferir de novo"}</span>
        <span aria-hidden={fazendo !== "testando"}>{chave ? "Testando…" : "Conferindo…"}</span>
      </span>
    </Botao>
  );
  const saidas: Partial<Record<EstadoDaFonte, ReactNode>> = {
    recusada: <Botao variante="contorno" onClick={() => setAberto("trocar")}>Trocar a chave</Botao>,
    sem_credito: (
      <>
        {botaoTestar}
        {provedor?.endereco && (
          <a className="tb-fonte__fora" href={provedor.endereco} target="_blank" rel="noreferrer noopener">
            Abrir {provedor.nome}
            <ExternalLink size={13} aria-hidden="true" />
          </a>
        )}
      </>
    ),
    fora_do_ar: botaoTestar,
    nao_testada: botaoTestar,
    falta_entrar: fonte.entraComGoogle ? (
      <Botao variante="contorno" aria-disabled={fazendo !== null} onClick={() => !fazendo && entrar()}>
        Entrar com o Google
      </Botao>
    ) : (
      botaoTestar
    ),
  };
  const problema = fonte.estado !== "pronta" && fonte.estado !== "acabou";
  const quantos = bots === 1 ? "1 bot usa" : `${bots} bots usam`;

  return (
    <article className="tb-fonte" aria-label={fonte.nome}>
      <header className="tb-fonte__topo">
        <span className="tb-fonte__textos">
          <strong>
            <span title={fonte.nome}>{fonte.nome}</span>
            {fonte.experimental && <em>Experimental</em>}
          </strong>
          <span>
            {fonte.origem}
            {bots > 0 && ` · ${quantos}`}
          </span>
          {chave?.endereco && <span title={chave.endereco}>{chave.endereco}</span>}
        </span>
        <span className={`tb-fonte__estado tb-fonte__estado--${estado.tom}`} role="status">
          {estado.tom === "bom" ? <Check size={13} strokeWidth={2.4} aria-hidden="true" /> : <i />}
          {estado.rotulo}
        </span>
        {podeMudar && (chave ? (
          <Menu
            alinhar="end"
            gatilho={
              <BotaoIcone rotulo={`Opções de ${fonte.nome}`} className="tb-fonte__mais">
                <Ellipsis size={17} />
              </BotaoIcone>
            }
            itens={[
              ...(fonte.estado === "pronta" && !principal && aoUsarNosBots
                ? [{ rotulo: "Usar nos bots", icone: <Check size={15} />, aoClicar: () => void tentar(null, aoUsarNosBots) }]
                : []),
              { rotulo: "Testar de novo", icone: <RefreshCw size={15} />, aoClicar: testar },
              { rotulo: "Trocar a chave", icone: <KeyRound size={15} />, aoClicar: () => setAberto("trocar") },
              { rotulo: "Mudar o nome", icone: <Pencil size={15} />, aoClicar: () => setAberto("nome") },
              { tipo: "divisor" },
              { rotulo: "Tirar daqui", icone: <Trash2 size={15} />, perigo: true, aoClicar: aoTirar },
            ]}
          />
        ) : (
          <span className="tb-fonte__mais tb-fonte__mais--vago" />
        ))}
      </header>

      {fonte.limites.length > 0 && (
        <ul className="tb-fonte__limites">
          {fonte.limites.map((l) => (
            <Limite key={l.nome} {...l} />
          ))}
        </ul>
      )}

      {problema && !google && aberto !== "trocar" && (
        <div className="tb-fonte__problema">
          <p>{comComando(fonte.aviso ?? MOTIVOS[fonte.estado] ?? "")}</p>
          {podeMudar && <div>{saidas[fonte.estado]}</div>}
        </div>
      )}

      {google && (
        <EntrarComGoogle
          motor={fonte.motor}
          endereco={google}
          aoEntrar={async () => {
            await atualizarMotores();
            setGoogle(null);
          }}
          aoFechar={() => setGoogle(null)}
        />
      )}

      {aberto === "trocar" && chave && (
        <CampoDeChave
          provedor={chave.provedor}
          aoGuardar={async (valor) => {
            await mudarChave(chave.id, { valor });
            setAberto(null);
          }}
          aoFechar={() => setAberto(null)}
        />
      )}

      {chave && fonte.estado === "pronta" && podeMudar && fonte.modelos.length > 0 && (
        <div className="tb-fonte__modelo">
          <span>Modelo de sempre</span>
          <EscolherIa
            rotulo={`Modelo de ${fonte.nome}`}
            fontes={[fonte]}
            motores={[]}
            valor={{ ...escolhaDaFonte(fonte), esforco: null }}
            aoEscolher={(e) => e?.modelo && void tentar(null, () => aoMudarModelo(e.modelo!.slice(chave.id.length + 1)))}
          />
        </div>
      )}
      {chave?.provedor === "anthropic" && fonte.estado === "pronta" && (
        <p className="tb-fonte__nota">Se o filtro de segurança recusar um pedido por engano, outro Claude responde no lugar.</p>
      )}
      {erro && (
        <p className="tb-fonte__erro" role="alert">
          {erro}
        </p>
      )}

      {aberto === "nome" && chave && (
        <DialogoTexto
          titulo="Nome da chave"
          rotulo="Nome da chave"
          valorInicial={fonte.nome}
          acao="Guardar"
          aoSalvar={(nome) => void tentar(null, () => mudarChave(chave.id, { nome }))}
          aoFechar={() => setAberto(null)}
        />
      )}
    </article>
  );
}

/** O servidor marca com crases o que é para digitar no terminal. */
const comComando = (texto: string) => texto.split("`").map((t, i) => (i % 2 ? <code key={i}>{t}</code> : t));

function Limite({ nome, usado, zeraEm }: Fonte["limites"][number]) {
  const parte = Math.max(0, Math.min(100, Math.round(usado * 100)));
  const volta = quandoVolta(zeraEm);
  return (
    <li>
      <span>{nome}</span>
      <span
        className={`tb-fonte__barra ${parte >= 95 ? "tb-fonte__barra--cheia" : ""}`}
        role="progressbar"
        aria-label={nome}
        aria-valuenow={parte}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <i style={{ width: `${parte}%` }} />
      </span>
      <span>{parte}%</span>
      <span>{volta && `Zera ${volta}`}</span>
    </li>
  );
}
