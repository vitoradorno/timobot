import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, ChevronDown, ExternalLink } from "lucide-react";
import { PROVEDORES_IA, type ChaveIa, type ProvedorIa } from "@comum/ia";
import type { MotorId } from "@comum/tipos";
import { Botao } from "@/componentes/Botao";
import { Selecao } from "@/componentes/Selecao";
import { api, type NovaChaveIa } from "@/estado/api";
import { CampoDeEntrada } from "@/telas/entrada/pecas";
import { valeContaDaMaquina, type PropsDaEtapa } from "./Comeco";
import { EntrarComGoogle } from "./EntrarComGoogle";
import { carregarIa, useComeco } from "./estado";
import { iasProntas } from "./ias";
import { Acoes, Pergunta } from "./Pergunta";
import "./EtapaIa.css";

export function EtapaIa({ espaco, palco, avancar, avulsa, administra }: PropsDaEtapa) {
  const { motores, chaves, escolhido } = useComeco();
  const [comChave, setComChave] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [google, setGoogle] = useState<{ motor: MotorId; endereco: string } | null>(null);
  const [abrindoGoogle, setAbrindoGoogle] = useState(false);

  const daMaquina = valeContaDaMaquina(espaco, administra);
  const prontas = motores ? iasProntas(motores, chaves, daMaquina) : [];
  const temPronta = prontas.length > 0;
  const temEscolhida = escolhido !== null && prontas.includes(escolhido);
  const programas = daMaquina && motores ? motores.filter((m) => m.id !== "api" && m.instalado) : [];

  const boas = chaves.filter((c) => c.estado === "ok");
  const indisponiveis = chaves.filter((c) => c.estado !== "ok");

  // Acordou: só festeja quando a pessoa viu ele dormindo antes.
  const dormia = useRef(false);
  useEffect(() => {
    if (motores === null) return;
    if (!temPronta) dormia.current = true;
    else if (dormia.current) {
      dormia.current = false;
      useComeco.setState({ fala: "Acordei!" });
      palco.current?.comemorar();
    }
  }, [motores, temPronta, palco]);

  const seguir = async () => {
    setErro(null);
    setEnviando(true);
    try {
      if (temEscolhida) await usarNosBots(escolhido, prontas);
      await avancar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  const entrarComGoogle = async (motor: MotorId) => {
    setErro(null);
    setAbrindoGoogle(true);
    try {
      const resposta = await api.entrarNoMotor(motor);
      if ("endereco" in resposta) setGoogle({ motor, endereco: resposta.endereco });
      else await carregarIa(true);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setAbrindoGoogle(false);
    }
  };

  return (
    <>
      <Pergunta titulo="De onde vem a inteligência?">
        {daMaquina
          ? "Os bots pensam com uma IA que você já assina ou com uma chave de API."
          : "Neste espaço, os bots pensam com uma chave de API, que vale para todo mundo daqui."}
      </Pergunta>

      <div className="tb-com__lista" role="radiogroup" aria-label="IA que os bots usam">
        {motores === null && <Esqueleto />}
        {programas.map((m) => (
          <LinhaDaIa
            key={m.id}
            id={m.id}
            nome={m.nome}
            detalhe={m.conectado ? "Conta já logada nesta máquina" : semCrase(m.ajuda)}
            experimental={m.experimental}
            pronta={m.conectado}
            escolhida={escolhido === m.id}
            acao={
              m.id === "antigravity" && !m.conectado && !google ? (
                <Botao disabled={m.entrar !== "google" || abrindoGoogle} aria-busy={abrindoGoogle} onClick={() => void entrarComGoogle(m.id)}>
                  Entrar com o Google
                </Botao>
              ) : undefined
            }
          />
        ))}
        {boas.length > 0 && (
          <LinhaDaIa
            id="api"
            nome={boas.map(nomeDaChave).join(" e ")}
            detalhe={boas.length === 1 ? `Chave de API ${boas[0].fim}` : `${boas.length} chaves de API`}
            pronta
            escolhida={escolhido === "api"}
          />
        )}
        {indisponiveis.map((c) => (
          <LinhaDaIa key={c.id} id="api" nome={nomeDaChave(c)} detalhe={c.aviso ?? "Confira a chave nos ajustes."} pronta={false} escolhida={false} />
        ))}
        {motores !== null && programas.length === 0 && chaves.length === 0 && !comChave && (
          <p className="tb-com__nada">{daMaquina ? "Não achei nenhum programa de IA nesta máquina." : "Este espaço ainda não tem nenhuma chave."}</p>
        )}
      </div>

      {google && (
        <EntrarComGoogle
          {...google}
          aoEntrar={async () => {
            await carregarIa(true);
            setGoogle(null);
          }}
          aoFechar={() => setGoogle(null)}
        />
      )}
      {comChave ? (
        <FormularioDeChave
          aoGuardar={async (dados) => {
            const chave = await api.criarChave(dados);
            if (chave.estado === "recusada") {
              await api.excluirChave(chave.id).catch(() => undefined);
              throw new Error(chave.aviso ?? "O provedor recusou esta chave. Confira se ela veio inteira.");
            }
            useComeco.setState({ chaveColada: dados, escolhido: "api" });
            await carregarIa();
            setComChave(false);
          }}
          aoFechar={() => setComChave(false)}
        />
      ) : (
        <button type="button" className="tb-com__abrir" onClick={() => setComChave(true)}>
          <span>{chaves.length > 0 ? "Usar outra chave de API" : "Usar uma chave de API"}</span>
          <ChevronDown size={16} />
        </button>
      )}

      {daMaquina && programas.some((m) => m.conectado) && (
        <p className="tb-com__nota">
          A conta logada nesta máquina é sua e vale só no seu espaço pessoal. Para o time usar os bots, ligue uma chave de API.
        </p>
      )}
      {temPronta && !temEscolhida && <p className="tb-com__nota">Marque a IA que os bots vão usar.</p>}
      {erro && (
        <p className="tb-com__erro" role="alert">
          {erro}
        </p>
      )}

      {!comChave && (
        <Acoes
          principal={avulsa ? "Pronto" : "Continuar"}
          desabilitado={!temEscolhida}
          enviando={enviando}
          rotuloEnviando="Guardando"
          aoSeguir={() => void seguir()}
          pular={avulsa ? undefined : { texto: "Pular por enquanto", aoPular: () => void avancar() }}
        />
      )}
    </>
  );
}

const nomeDaChave = (c: ChaveIa) => c.nome || (PROVEDORES_IA.find((p) => p.id === c.provedor)?.nome ?? "Chave de API");
const semCrase = (texto: string | null) => (texto ?? "Falta entrar na conta.").replaceAll("`", "");

/** IA padrão do espaço, e a dos bots que nasceram apontados para uma que não está pronta. */
async function usarNosBots(motor: MotorId, prontas: MotorId[]) {
  await api.atualizarPreferencias({ motorPadrao: motor });
  const { bots } = await api.estado();
  for (const b of bots) {
    if (b.principal ? b.motor !== motor : !prontas.includes(b.motor)) await api.atualizarBot(b.id, { motor, modelo: null });
  }
}

interface PropsLinha {
  id: MotorId;
  nome: string;
  detalhe: string;
  experimental?: boolean;
  pronta: boolean;
  escolhida: boolean;
  acao?: ReactNode;
}

function LinhaDaIa({ id, nome, detalhe, experimental, pronta, escolhida, acao }: PropsLinha) {
  return (
    <label className={`tb-com__ia ${pronta ? "" : "tb-com__ia--fora"} ${acao ? "tb-com__ia--acao" : ""}`}>
      <input type="radio" name="ia" className="tb-com__bolinha" checked={escolhida && pronta} disabled={!pronta} onChange={() => useComeco.setState({ escolhido: id })} />
      <span className="tb-com__ia-textos">
        <strong>
          {nome}
          {experimental && <em className="tb-com__experimental">Experimental</em>}
        </strong>
        <span>{detalhe}</span>
      </span>
      {pronta && (
        <span className="tb-com__selo">
          <Check size={13} strokeWidth={2.4} />
          Pronta
        </span>
      )}
      {acao}
    </label>
  );
}

function Esqueleto() {
  return (
    <div className="tb-com__ia" role="status">
      <i className="tb-com__osso" style={{ width: 18, height: 18, borderRadius: "50%" }} />
      <span className="tb-com__ia-textos">
        <i className="tb-com__osso" style={{ width: 110, height: 14 }} />
        <i className="tb-com__osso" style={{ width: 210, height: 12, marginTop: 6 }} />
      </span>
      <span className="sr-only">Procurando programas de IA nesta máquina</span>
    </div>
  );
}

function FormularioDeChave({ aoGuardar, aoFechar }: { aoGuardar: (dados: NovaChaveIa) => Promise<void>; aoFechar: () => void }) {
  const [provedor, setProvedor] = useState<ProvedorIa>("openrouter");
  const [valor, setValor] = useState("");
  const [endereco, setEndereco] = useState("");
  const [erro, setErro] = useState<{ chave?: string; endereco?: string }>({});
  const [conferindo, setConferindo] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const campoEndereco = useRef<HTMLInputElement>(null);
  const p = PROVEDORES_IA.find((x) => x.id === provedor)!;
  const compativel = provedor === "compativel";

  useEffect(() => campo.current?.focus(), []);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (conferindo) return;
    const chave = valor.trim();
    if (compativel && !/^https?:\/\/\S+$/.test(endereco.trim())) {
      setErro({ endereco: "Comece com http:// ou https://" });
      return campoEndereco.current?.focus();
    }
    if (!chave && !compativel) {
      setErro({ chave: "Cole a chave aqui." });
      return campo.current?.focus();
    }
    if (p.comeco && !chave.startsWith(p.comeco)) {
      setErro({ chave: `As chaves da ${p.nome} começam com ${p.comeco}` });
      return campo.current?.focus();
    }
    setErro({});
    setConferindo(true);
    try {
      await aoGuardar({ provedor, valor: chave, ...(compativel ? { endereco: endereco.trim() } : {}) });
    } catch (falhou) {
      setConferindo(false);
      setErro({ chave: (falhou as Error).message });
      campo.current?.focus();
    }
  };

  return (
    <form className="tb-com__chave" onSubmit={(e) => void enviar(e)} noValidate autoComplete="off">
      <div className="tb-com__chave-topo">
        <Selecao
          rotulo="De quem é a chave"
          valor={provedor}
          opcoes={PROVEDORES_IA.map((x) => ({ valor: x.id, rotulo: x.nome }))}
          aoMudar={(v) => {
            setProvedor(v as ProvedorIa);
            setErro({});
          }}
        />
        {p.endereco && (
          <a href={p.endereco} target="_blank" rel="noreferrer noopener">
            Criar uma chave
            <ExternalLink size={13} />
          </a>
        )}
      </div>
      <p className="tb-com__chave-texto">{p.descricao}</p>
      {compativel && (
        <CampoDeEntrada ref={campoEndereco} rotulo="Endereço" placeholder="http://localhost:11434/v1" inputMode="url" spellCheck={false} value={endereco} erro={erro.endereco} onChange={(e) => setEndereco(e.target.value)} />
      )}
      <CampoDeEntrada
        ref={campo}
        rotulo={compativel ? "Chave, se tiver" : "Chave"}
        type="password"
        // Chave não é senha de conta: sem isto o navegador oferece para guardar no lugar da senha da pessoa.
        autoComplete="off"
        data-1p-ignore
        data-lpignore="true"
        placeholder={p.comeco ? `${p.comeco}…` : undefined}
        value={valor}
        erro={erro.chave}
        ajuda="Fica só neste servidor e não aparece de novo."
        onChange={(e) => {
          setValor(e.target.value);
          setErro({});
        }}
      />
      <div className="tb-com__chave-acoes">
        <Botao variante="fantasma" tamanho="lg" onClick={aoFechar} disabled={conferindo}>
          Cancelar
        </Botao>
        <Botao type="submit" variante="primario" tamanho="lg" disabled={conferindo}>
          {conferindo ? "Conferindo…" : "Conferir e guardar"}
        </Botao>
      </div>
    </form>
  );
}
