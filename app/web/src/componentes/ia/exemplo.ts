import { PROVEDORES_IA, type ChaveIa, type ModeloDeChave, type ProvedorIa, type ResumoUsoIa, type UsoPorFonte, type UsoSeparado } from "@comum/ia";
import type { EstadoMotor, Preferencias } from "@comum/tipos";
import { ErroApi, SEM_CONEXAO } from "@/estado/api";
import { useConta } from "@/estado/conta";
import type { DadosDeIa } from "@/estado/ia";
import { useLoja } from "@/estado/loja";
import { hojeNoFuso, type FormaDeVer } from "./uso";

/**
 * Dados inventados das telas de IA e de uso, para `?exemplo=ia-<nome>` e `?exemplo=uso-<nome>`. Qualquer outro
 * `?exemplo` cai no primeiro cenário.
 */

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const daqui = (horas: number) => new Date(Date.now() + horas * 3_600_000).toISOString();

const modelo = (id: string, nome: string, entrada: number, saida: number, recomendado = false): ModeloDeChave => ({
  id,
  nome,
  contexto: 400_000,
  imagem: true,
  preco: { entrada, saida },
  ...(recomendado ? { recomendado } : {}),
});

const EMPRESAS = ["aurora", "boreal-labs", "nimbus", "quasar-research", "tamandua", "vento-sul"];
const MODELOS: Record<ProvedorIa, ModeloDeChave[]> = {
  anthropic: [
    modelo("claude-opus-5-5", "Claude Opus 5.5", 5, 25, true),
    modelo("claude-sonnet-5-5", "Claude Sonnet 5.5", 3, 15, true),
    modelo("claude-haiku-5-5", "Claude Haiku 5.5", 1, 5, true),
  ],
  openai: [
    modelo("gpt-6.2-sol", "GPT-6.2 Sol", 2, 10, true),
    modelo("gpt-6.3-astra", "GPT-6.3 Astra", 8, 40, true),
    modelo("gpt-6.1-terra", "GPT-6.1 Terra", 1, 5, true),
    modelo("gpt-6-luna", "GPT-6 Luna", 0.1, 0.5, true),
  ],
  gemini: [modelo("gemini-4-neon", "Gemini 4 Neon", 3, 15, true), modelo("gemini-4-hydrogen", "Gemini 4 Hydrogen", 1.5, 7.5, true)],
  openrouter: [
    modelo("anthropic/claude-opus-5.5", "Anthropic: Claude Opus 5.5", 5, 25, true),
    modelo("anthropic/claude-sonnet-5.5", "Anthropic: Claude Sonnet 5.5", 3, 15, true),
    modelo("openai/gpt-6.2-sol", "OpenAI: GPT-6.2 Sol", 2, 10, true),
    modelo("google/gemini-4-neon", "Google: Gemini 4 Neon", 3, 15, true),
    ...Array.from({ length: 312 }, (_, i) => {
      const empresa = EMPRESAS[i % EMPRESAS.length];
      const preco = [0, 0.4, 2, 6, 12, 30][(i * 7) % 6];
      const nome = `${empresa}/conversa-${100 + i}${i % 11 === 0 ? "-instrucoes-longas-edicao-especial-previa" : ""}`;
      return modelo(nome, nome, preco / 4, preco);
    }),
  ],
  compativel: [{ id: "tucano-8b", nome: "tucano-8b", contexto: null, imagem: false }],
};

const chave = (id: string, provedor: ProvedorIa, muda: Partial<ChaveIa> = {}): ChaveIa => ({
  id,
  provedor,
  nome: PROVEDORES_IA.find((p) => p.id === provedor)!.nome,
  fim: "…a9f2",
  endereco: null,
  modelos: MODELOS[provedor],
  modeloPadrao: MODELOS[provedor][0]?.id ?? null,
  estado: "ok",
  aviso: null,
  criadaEm: daqui(-240),
  usadaEm: daqui(-1),
  ...muda,
});

const quebrada = (id: string, provedor: ProvedorIa, estado: ChaveIa["estado"], muda: Partial<ChaveIa> = {}) =>
  chave(id, provedor, { estado, modelos: [], modeloPadrao: null, ...muda });

interface Mundo {
  motores: EstadoMotor[];
  chaves: ChaveIa[];
  preferencias: Partial<Preferencias>;
  time: boolean;
  papel: "dono" | "membro";
  chavesFalham: "nunca" | "sempre" | "nao_responde";
  uso: "misto" | "plano" | "chave" | "vazio" | "erro" | "nao_responde";
}

const comClaude = (muda: Partial<EstadoMotor>) => (m: Mundo) => {
  m.motores = m.motores.map((x) => (x.id === "claude" ? { ...x, ...muda } : x));
};
const soChaves = (m: Mundo) => {
  m.time = true;
  m.motores = m.motores.map((x) => (x.id === "api" ? x : { ...x, conectado: false, fonte: null, instalado: false, limites: [] }));
};
const NO_LIMITE = comClaude({
  limites: [
    { nome: "Janela de 5 horas", usado: 1, zeraEm: daqui(2.6) },
    { nome: "Uso semanal", usado: 0.41, zeraEm: daqui(100) },
  ],
});

const CENARIOS: Record<string, (m: Mundo) => void> = {
  "": () => undefined,
  "ia-acabou": NO_LIMITE,
  "ia-acabou-sozinha": (m) => {
    NO_LIMITE(m);
    m.chaves = [];
    m.preferencias = { reservas: [] };
    m.motores = m.motores.filter((x) => x.id !== "codex");
  },
  "ia-vazia": (m) => {
    soChaves(m);
    m.chaves = [];
    m.preferencias = { reservas: [] };
  },
  "ia-time": (m) => {
    soChaves(m);
    m.chaves = [chave("k_ant", "anthropic", { nome: "Anthropic do Estúdio Aurora, conta da coordenação administrativa" }), chave("k_or", "openrouter", { fim: "…77Qd" })];
    m.preferencias = { motorPadrao: "api", modeloPadrao: "k_ant/claude-opus-5-5", reservas: [{ motor: "api", modelo: "k_or/anthropic/claude-sonnet-5.5" }] };
  },
  "ia-membro": (m) => {
    CENARIOS["ia-time"](m);
    m.papel = "membro";
  },
  "ia-problemas": (m) => {
    m.motores = m.motores.map((x) =>
      x.id === "claude" ? { ...x, conectado: false, fonte: null, limites: [], ajuda: "A conta saiu. Rode `claude auth login` no terminal desta máquina." } : x,
    );
    m.chaves = [
      quebrada("k_1", "openai", "recusada", { aviso: "A OpenAI recusou esta chave. Ela pode ter sido apagada ou trocada." }),
      quebrada("k_2", "openrouter", "sem_credito", { aviso: "Os créditos desta chave no OpenRouter acabaram. Adicione saldo ou troque a chave nos ajustes." }),
      quebrada("k_3", "compativel", "fora_do_ar", {
        nome: "Servidor da sala dos fundos",
        fim: "",
        endereco: "http://servidor-de-modelos-da-sala-dos-fundos.local:11434/v1",
      }),
      quebrada("k_4", "gemini", "nao_testada"),
    ];
  },
  "ia-google": (m) => {
    m.motores = m.motores.map((x) => (x.id === "antigravity" ? { ...x, conectado: true, fonte: "conta", ajuda: null, entrar: null } : x));
  },
  "ia-carregando": (m) => {
    m.chavesFalham = "nao_responde";
  },
  "ia-erro": (m) => {
    m.chavesFalham = "sempre";
  },
  "uso-plano": (m) => {
    m.uso = "plano";
  },
  "uso-chave": (m) => {
    CENARIOS["ia-time"](m);
    m.uso = "chave";
  },
  "uso-vazio": (m) => {
    m.uso = "vazio";
  },
  "uso-erro": (m) => {
    m.uso = "erro";
  },
  "uso-carregando": (m) => {
    m.uso = "nao_responde";
  },
  "uso-time": (m) => {
    m.time = true;
  },
};

let pronto: DadosDeIa | null = null;

export function dadosDeExemplo(): DadosDeIa {
  return (pronto ??= preparar());
}

function preparar(): DadosDeIa {
  const loja = useLoja.getState();
  const m: Mundo = {
    motores: [
      ...loja.motores
        .filter((x) => x.id !== "simulado")
        .map((x): EstadoMotor =>
          x.id === "antigravity"
            ? { ...x, nome: "Antigravity", fonte: null, conectado: false, experimental: true, entrar: "google", ajuda: "Entre com o Google para usar o Antigravity." }
            : x,
        ),
      { id: "api", nome: "Chave de API", instalado: true, conectado: true, versao: null, fonte: "chave", ajuda: null, modelos: [], esforcos: ["low", "medium", "high"], limites: [] },
    ],
    chaves: [chave("k_or", "openrouter", { fim: "…77Qd" })],
    preferencias: {},
    time: false,
    papel: "dono",
    chavesFalham: "nunca",
    uso: "misto",
  };
  (CENARIOS[new URLSearchParams(location.search).get("exemplo") ?? ""] ?? CENARIOS[""])(m);

  useLoja.setState({ motores: m.motores, preferencias: { ...loja.preferencias, ...m.preferencias } });
  const { inicio, espacoAbertoId } = useConta.getState();
  if (inicio) {
    const espacos = inicio.espacos.map((e) => (e.id === espacoAbertoId ? { ...e, papel: m.papel, tipo: m.time ? ("time" as const) : ("pessoal" as const) } : e));
    useConta.setState({ inicio: { ...inicio, espacos } });
  }

  const achar = (id: string) => {
    const c = m.chaves.find((x) => x.id === id);
    if (!c) throw new ErroApi(404, "Esta chave já foi removida.");
    return c;
  };
  const trocar = (c: ChaveIa) => {
    m.chaves = m.chaves.map((x) => (x.id === c.id ? c : x));
    return c;
  };
  const recusar = (valor: string) => {
    if (valor.includes("errada")) throw new ErroApi(400, "O serviço recusou a chave. Confira se ela veio inteira.");
  };
  return {
    chaves: async () => {
      await espera(120);
      if (m.chavesFalham === "nao_responde") return new Promise(() => {});
      if (m.chavesFalham === "sempre") throw new ErroApi(0, SEM_CONEXAO);
      return m.papel === "membro" ? m.chaves.map((c) => ({ ...c, fim: "", endereco: null })) : m.chaves;
    },
    criar: async ({ provedor, valor, endereco }) => {
      await espera(900);
      recusar(valor);
      const dados = { fim: valor ? `…${valor.slice(-4)}` : "", endereco: endereco ?? null };
      const id = `k_nova${m.chaves.length}`;
      const nova = valor.includes("zerada") ? quebrada(id, provedor, "sem_credito", { ...dados, aviso: "A conta desta chave está sem crédito. Coloque mais e teste de novo." }) : chave(id, provedor, dados);
      m.chaves = [...m.chaves, nova];
      return nova;
    },
    mudar: async (id, { valor, ...resto }) => {
      await espera(valor ? 900 : 150);
      if (valor === undefined) return trocar({ ...achar(id), ...resto });
      recusar(valor);
      const c = achar(id);
      return trocar({ ...chave(id, c.provedor), nome: c.nome, endereco: c.endereco, fim: `…${valor.slice(-4)}` });
    },
    testar: async (id) => {
      await espera(1100);
      const c = achar(id);
      return trocar(c.estado === "nao_testada" || c.estado === "fora_do_ar" ? { ...c, estado: "ok", aviso: null, modelos: MODELOS[c.provedor], modeloPadrao: MODELOS[c.provedor][0].id } : c);
    },
    tirar: async (id) => {
      await espera(150);
      m.chaves = m.chaves.filter((c) => c.id !== id);
    },
    uso: async (dias, por) => {
      await espera(200);
      if (m.uso === "nao_responde") return new Promise(() => {});
      if (m.uso === "erro") throw new ErroApi(0, SEM_CONEXAO);
      return usoInventado(dias, por, m.uso);
    },
  };
}

const fonte = (rodadas: number, custoPorRodada: number): UsoPorFonte => ({
  rodadas,
  entrada: rodadas * 5200,
  saida: rodadas * 900,
  cache: rodadas * 21_000,
  custoUsd: rodadas * custoPorRodada,
});
const separado = (conta: UsoPorFonte, chaveApi: UsoPorFonte): UsoSeparado => ({
  rodadas: conta.rodadas + chaveApi.rodadas,
  entrada: conta.entrada + chaveApi.entrada,
  saida: conta.saida + chaveApi.saida,
  cache: conta.cache + chaveApi.cache,
  custoUsd: conta.custoUsd + chaveApi.custoUsd,
  conta,
  chaveApi,
});

const PESSOAS = ["Maria Fernanda de Albuquerque Santos", "Rafael Nogueira", "Automático", "Beatriz Albuquerque dos Santos", "Zé"];
const ROTINAS = ["Sem rotina", "Placar de segunda", "Resumo das campanhas de fim de ano para a diretoria", "Cobranças do dia"];

function usoInventado(dias: number, por: FormaDeVer, tipo: Exclude<Mundo["uso"], "erro" | "nao_responde">): ResumoUsoIa {
  const { bots, preferencias } = useLoja.getState();
  const hoje = Date.parse(`${hojeNoFuso(preferencias.fuso)}T00:00:00Z`);
  const porDia: ResumoUsoIa["porDia"] = [];
  let noPlano = 0;
  let naChave = 0;
  for (let i = dias - 1; i >= 0 && tipo !== "vazio"; i--) {
    const data = new Date(hoje - i * 86_400_000);
    const fimDeSemana = [0, 6].includes(data.getUTCDay());
    const base = fimDeSemana ? i % 3 : 6 + ((i * 13) % 17);
    const cobradas = i % 9 === 4 ? Math.round(base * 0.8) : i % 4 === 1 ? 3 : 0;
    const plano = tipo === "chave" ? 0 : base;
    const paga = tipo === "plano" ? 0 : tipo === "chave" ? base : cobradas;
    if (plano + paga === 0) continue;
    noPlano += plano;
    naChave += paga;
    porDia.push({ dia: data.toISOString().slice(0, 10), ...separado(fonte(plano, 0.058), fonte(paga, 0.0432)) });
  }
  const nomes: Array<[string, string]> =
    por === "bot" ? bots.map((b) => [b.id, b.nome])
    : por === "pessoa" ? PESSOAS.map((n, i) => [`c_${i}`, n])
    : por === "rotina" ? ROTINAS.map((n, i) => [`r_${i}`, n])
    : [];
  const pesos = nomes.map((_, i) => 1 / (i + 1) ** 1.3);
  const soma = pesos.reduce((a, b) => a + b, 0);
  const divididas = nomes.map(([chaveDaLinha, nome], i) => ({
    chave: chaveDaLinha,
    nome,
    ...separado(fonte(Math.round((noPlano * pesos[i]) / soma), 0.058), fonte(Math.round((naChave * pesos[nomes.length - 1 - i]) / soma), 0.0432)),
  }));
  const porMotor = [
    { chave: "claude", nome: "Claude", ...separado(fonte(Math.round(noPlano * 0.8), 0.058), fonte(0, 0)) },
    { chave: "codex", nome: "Codex", ...separado(fonte(noPlano - Math.round(noPlano * 0.8), 0.058), fonte(0, 0)) },
    { chave: "api", nome: "Chave de API", ...separado(fonte(0, 0), fonte(naChave, 0.0432)) },
  ];
  return {
    desde: new Date(hoje - dias * 86_400_000).toISOString(),
    total: { chave: "total", nome: "Total", ...separado(fonte(noPlano, 0.058), fonte(naChave, 0.0432)) },
    linhas: (por === "motor" ? porMotor : divididas).filter((l) => l.rodadas > 0),
    porDia,
  };
}
