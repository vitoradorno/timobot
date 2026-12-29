import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from "react";
import { Avatar, type AvatarRef } from "@/avatar/Avatar";
import type { Humor } from "@/avatar/boneco";
import type { CorId, FormaId } from "@/avatar/formas";
import { coresDoPersonagem, usarEscuro } from "@/avatar/tema";
import { lugarNaJanela, lugarNoPainel, TURMA, type Lugar } from "./lugares";
import { seguirPessoa, type Atencao } from "./olhar";
import "./Palco.css";

export interface PersonagemNoPalco {
  /** quem continua de uma cena para a outra mantém o id, e desliza para o lugar novo */
  id: string;
  forma: FormaId;
  cor: CorId;
  nome?: string;
  humor?: Humor;
}

export interface PessoaNoPalco {
  id: string;
  nome: string;
  cor: string;
  foto: string | null;
}

export interface PalcoRef {
  /** a turma balança a cabeça, uma vez */
  negar(): void;
  /** a turma pula de alegria */
  comemorar(): void;
}

interface Props {
  /** janela: a turma espia pela borda de baixo da tela inteira; painel: dentro do quadro das boas-vindas */
  modo: "janela" | "painel";
  /** o primeiro é quem fala; sem lista, no modo janela, vem a turma toda */
  personagens?: PersonagemNoPalco[];
  /** círculos vazios esperando gente do time */
  vagas?: number;
  pessoas?: PessoaNoPalco[];
  fala?: string | null;
  computador?: { andamento: number | null; pronto: boolean } | null;
  className?: string;
  ref?: Ref<PalcoRef>;
}

/** Tamanho em que cada boneco é desenhado; o palco só escala, para a mudança de tamanho também ter mola. */
const TAMANHO_BASE = 240;
const ENTRE_UM_E_OUTRO_MS = 65;
const SAIDA_MS = 560;
const FESTA_MS = 1900;

type Atuando = PersonagemNoPalco & { saindo?: boolean };

/** Quem saiu da lista fica até terminar de descer. */
function usarElenco(personagens: PersonagemNoPalco[]): Atuando[] {
  const [elenco, setElenco] = useState<Atuando[]>(personagens);
  const chave = JSON.stringify(personagens);

  useEffect(() => {
    const agora = JSON.parse(chave) as PersonagemNoPalco[];
    const ficam = new Set(agora.map((p) => p.id));
    setElenco((antes) => [...agora, ...antes.filter((p) => !ficam.has(p.id)).map((p) => ({ ...p, saindo: true }))]);
    const t = window.setTimeout(() => setElenco((antes) => (antes.some((p) => p.saindo) ? antes.filter((p) => !p.saindo) : antes)), SAIDA_MS);
    return () => window.clearTimeout(t);
  }, [chave]);

  return elenco;
}

function usarMedida(): [React.RefObject<HTMLDivElement | null>, { largura: number; altura: number }] {
  const ref = useRef<HTMLDivElement>(null);
  const [medida, setMedida] = useState({ largura: 0, altura: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ler = () => setMedida({ largura: el.clientWidth, altura: el.clientHeight });
    ler();
    const vigia = new ResizeObserver(ler);
    vigia.observe(el);
    return () => vigia.disconnect();
  }, []);
  return [ref, medida];
}

const iniciais = (nome: string) => {
  const partes = nome.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? "") + (partes.length > 1 ? (partes.at(-1)?.[0] ?? "") : "")).toUpperCase();
};

export function Palco({ modo, personagens, vagas = 0, pessoas = [], fala = null, computador = null, className = "", ref }: Props) {
  const escuro = usarEscuro();
  const [palco, { largura, altura }] = usarMedida();
  const janela = modo === "janela";
  const elenco = usarElenco(personagens ?? (janela ? TURMA : []));
  const total = elenco.filter((p) => !p.saindo).length;

  const bonecos = useRef(new Map<string, AvatarRef>());
  const [chegou, setChegou] = useState<ReadonlySet<string>>(new Set());
  const [festa, setFesta] = useState(false);
  const relogioDaFesta = useRef(0);

  useImperativeHandle(ref, () => ({
    negar() {
      let i = 0;
      for (const b of bonecos.current.values()) window.setTimeout(() => b.negar(), (i++ % 5) * 24);
    },
    comemorar() {
      setFesta(true);
      window.clearTimeout(relogioDaFesta.current);
      relogioDaFesta.current = window.setTimeout(() => setFesta(false), FESTA_MS);
    },
  }));
  useEffect(() => () => window.clearTimeout(relogioDaFesta.current), []);

  // Cada um nasce embaixo da borda e sobe quando chega a vez dele.
  const novos = elenco.filter((p) => !p.saindo && !chegou.has(p.id)).map((p) => p.id);
  const chaveDosNovos = novos.join(" ");
  useEffect(() => {
    if (!chaveDosNovos || !largura) return;
    const relogios = chaveDosNovos.split(" ").map((id, i) =>
      window.setTimeout(() => setChegou((antes) => new Set(antes).add(id)), 40 + i * ENTRE_UM_E_OUTRO_MS),
    );
    return () => relogios.forEach((r) => window.clearTimeout(r));
  }, [chaveDosNovos, largura]);

  const comComputador = !!computador;
  usarOlhares(bonecos, palco, comComputador);

  const folga = !computador && vagas === 0 && pessoas.length === 0;
  const lugares = useMemo(() => {
    const mapa = new Map<string, Lugar>();
    if (!largura || !altura) return mapa;
    let vez = 0;
    for (const p of elenco) {
      const figura = janela ? TURMA.find((f) => f.id === p.id) : undefined;
      const lugar = figura ? lugarNaJanela(figura, largura, altura) : lugarNoPainel(p.saindo ? total : vez++, Math.max(total, 1), largura, altura, folga);
      if (lugar) mapa.set(p.id, lugar);
    }
    return mapa;
  }, [elenco, total, largura, altura, janela, folga]);

  const quemFala = elenco.find((p) => !p.saindo);
  const lugarDeQuemFala = quemFala && lugares.get(quemFala.id);
  const comNomes = !janela && total > 1 && total <= 5;

  return (
    <div ref={palco} className={`tb-palco tb-palco--${modo} ${className}`} aria-hidden="true">
      {computador && largura > 0 && <JanelaDoComputador {...computador} cor={elenco[1]?.cor ?? "azul"} largura={largura} altura={altura} />}

      {(vagas > 0 || pessoas.length > 0) && (
        <div className="tb-palco__gente">
          {pessoas.map((p) => (
            <span key={p.id} className="tb-palco__pessoa" style={{ background: p.foto ? undefined : coresDoPersonagem(p.cor, false).corpo }}>
              {p.foto ? <img src={p.foto} alt="" /> : iniciais(p.nome)}
            </span>
          ))}
          {Array.from({ length: Math.max(0, vagas - pessoas.length) }, (_, i) => (
            <span key={`vaga-${i}`} className="tb-palco__vaga" />
          ))}
        </div>
      )}

      {/* a ordem no documento não muda nunca: trocar um nó de lugar cortaria a mola no meio */}
      {[...elenco].sort((a, b) => a.id.localeCompare(b.id)).map((p) => {
        const lugar = lugares.get(p.id);
        if (!lugar) return null;
        const dentro = chegou.has(p.id) && !p.saindo;
        const { corpo, olho } = coresDoPersonagem(p.cor, escuro);
        const humor = festa ? "feliz" : (p.humor ?? "atento");
        return (
          <div
            key={p.id}
            className={["tb-palco__lugar", dentro ? "tb-palco__lugar--dentro" : "", p.saindo ? "tb-palco__lugar--saindo" : ""].join(" ")}
            style={{
              width: TAMANHO_BASE,
              height: TAMANHO_BASE,
              zIndex: lugar.camada,
              transform: `translate(${lugar.x - lugar.tamanho / 2}px, ${dentro ? lugar.y : altura + 24}px) scale(${lugar.tamanho / TAMANHO_BASE})`,
            }}
          >
            <div className={festa ? "tb-palco__pulo" : undefined} style={{ animationDelay: `${(lugar.camada % 5) * 70}ms` }}>
              <Avatar
                ref={(b) => {
                  if (b) bonecos.current.set(p.id, b);
                  else bonecos.current.delete(p.id);
                }}
                forma={p.forma}
                cor={corpo}
                corOlho={olho}
                humor={humor}
                tamanho={TAMANHO_BASE}
                reage={false}
              />
            </div>
          </div>
        );
      })}

      {comNomes &&
        elenco.map((p) => {
          const lugar = lugares.get(p.id);
          if (!lugar || !p.nome) return null;
          return (
            <span
              key={p.id}
              className={`tb-palco__nome ${chegou.has(p.id) && !p.saindo ? "tb-palco__nome--dentro" : ""}`}
              style={{ transform: `translate(${Math.min(largura - 44, Math.max(44, lugar.x))}px, ${lugar.y - 14}px)` }}
            >
              <span>{p.nome}</span>
            </span>
          );
        })}

      {lugarDeQuemFala && quemFala.humor === "dormindo" && !festa && (
        <span className="tb-palco__sono" style={{ left: lugarDeQuemFala.x + lugarDeQuemFala.tamanho * 0.36, top: lugarDeQuemFala.y + lugarDeQuemFala.tamanho * 0.02, fontSize: Math.max(16, lugarDeQuemFala.tamanho * 0.1) }}>
          <i>z</i>
          <i>z</i>
          <i>z</i>
        </span>
      )}

      {lugarDeQuemFala && (
        <span
          className={`tb-palco__fala ${fala ? "tb-palco__fala--dentro" : ""}`}
          style={{ left: lugarDeQuemFala.x, bottom: altura - lugarDeQuemFala.y + (comNomes && quemFala.nome ? 34 : 18) } as CSSProperties}
        >
          {fala}
        </span>
      )}
    </div>
  );
}

/** Um computador com a cara do dono: a tela inteira é o rosto dele, e abre os olhos quando fica pronta. */
function JanelaDoComputador({ andamento, pronto, cor, largura, altura }: { andamento: number | null; pronto: boolean; cor: string; largura: number; altura: number }) {
  const l = Math.min(largura * 0.66, altura * 0.62, 460);
  const a = l * 0.625;
  const { corpo } = coresDoPersonagem(cor, false);
  return (
    <div className="tb-palco__computador" style={{ width: l, height: a, top: altura * 0.13 }}>
      <div className="tb-palco__tela" style={{ background: corpo }}>
        <Avatar forma="bolinha" cor={corpo} corOlho="#ffffff" humor={pronto ? "atento" : "dormindo"} tamanho={l * 0.86} reage={false} />
        <span className="tb-palco__apagado" style={{ opacity: pronto ? 0 : 0.62 - 0.4 * (andamento ?? 0) }} />
        {pronto ? (
          <span className="tb-palco__doca">
            <i />
            <i />
            <i />
            <i />
          </span>
        ) : (
          <span className={`tb-palco__andamento ${andamento === null ? "tb-palco__andamento--sem-fim" : ""}`}>
            <i style={andamento === null ? undefined : { transform: `scaleX(${Math.max(0.03, andamento)})` }} />
          </span>
        )}
      </div>
    </div>
  );
}

/** Quem manda no olhar: a janela do computador, quando ela está em cena; senão, onde a pessoa está. */
function usarOlhares(bonecos: React.RefObject<Map<string, AvatarRef>>, palco: React.RefObject<HTMLDivElement | null>, comComputador: boolean) {
  useEffect(() => {
    let atencao: Atencao = { alvo: null, senha: "nao" };
    let espia = 0;
    let fecha = 0;
    let espiando = false;

    const aplicar = () => {
      let i = 0;
      for (const [id, b] of bonecos.current) {
        const lado = i++ % 2 ? 1 : -1;
        const curioso = espiando && id === quemEspia();
        if (atencao.senha !== "nao" && !curioso) {
          b.tampar(atencao.senha === "escondida");
          // De lado e um pouco para cima, cada um para o seu canto: quem não quer ver não fica de frente.
          b.olharPara({ x: lado > 0 ? window.innerWidth + 400 : -400, y: -200 });
          continue;
        }
        b.tampar(false);
        b.olharPara(alvoDe());
      }
    };
    const alvoDe = () => {
      const caixa = palco.current?.getBoundingClientRect();
      if (comComputador && caixa && !atencao.alvo) return { x: caixa.left + caixa.width / 2, y: caixa.top + caixa.height * 0.3 };
      return atencao.alvo;
    };
    const quemEspia = () => {
      const ids = [...bonecos.current.keys()];
      return ids.includes("t-coracao") ? "t-coracao" : ids.length > 1 ? ids[ids.length - 1] : null;
    };
    const agendarEspiada = () => {
      window.clearTimeout(espia);
      espia = window.setTimeout(() => {
        if (atencao.senha !== "escondida") return;
        espiando = true;
        aplicar();
        fecha = window.setTimeout(pararDeEspiar, 900);
      }, 2600 + Math.random() * 2400);
    };
    const pararDeEspiar = () => {
      window.clearTimeout(fecha);
      if (espiando) {
        espiando = false;
        aplicar();
      }
      if (atencao.senha === "escondida") agendarEspiada();
    };

    const parar = seguirPessoa((nova) => {
      const mudouSenha = nova.senha !== atencao.senha;
      atencao = nova;
      if (mudouSenha) {
        window.clearTimeout(espia);
        espiando = false;
        if (nova.senha === "escondida") agendarEspiada();
      }
      aplicar();
    }, pararDeEspiar);
    return () => {
      parar();
      window.clearTimeout(espia);
      window.clearTimeout(fecha);
    };
  }, [bonecos, palco, comComputador]);
}
