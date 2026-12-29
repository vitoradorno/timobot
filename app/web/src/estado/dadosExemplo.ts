import { exemploDoCampo } from "../telas/CampoMensagem.exemplo";
import { exemploDaLateral } from "../telas/paravoce/exemplo";
import { exemploConhecimento } from "../telas/bot/exemplo";
import type {
  Bot,
  Conector,
  EstadoInicial,
  EstadoMotor,
  Grupo,
  Habilidade,
  ItemBiblioteca,
  Memoria,
  Mensagem,
  ModeloBot,
  Preferencias,
  Referencia,
  RegraPermissao,
  ResumoComputador,
  ResumoUso,
  Rodada,
  Rotina,
  Secao,
  Segredo,
} from "@comum/tipos";
import type { PessoaResumo } from "@comum/contas";
import { exemploDeConversas } from "./exemploConversa";
import { criarExemploDoNavegador } from "./exemploNavegador";

const agora = Date.now();
const min = (n: number) => new Date(agora - n * 60_000).toISOString();
const hora = (n: number) => new Date(agora - n * 3_600_000).toISOString();

export const HTML_PAGINA_RECEITA = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Chocolate quente cremoso</title>
<style>
  :root { color-scheme: light; --bg: #ffffff; --fg: #141414; --muted: #6b6b6b; --line: #ececec; --line-strong: #d4d4d4; --box: #f4f4f4; }
  html[data-tema="escuro"] { color-scheme: dark; --bg: #1b1b1b; --fg: #f2f2f2; --muted: #a3a3a3; --line: #2a2a2a; --line-strong: #3a3a3a; --box: #242424; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--fg); margin: 0; padding: 36px 28px 90px; max-width: 700px; margin-inline: auto; line-height: 1.6; background: var(--bg); }
  h1 { font-size: 28px; margin: 0 0 6px; letter-spacing: -0.02em; }
  .sub { color: var(--muted); font-size: 14px; margin-bottom: 24px; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; padding: 16px 0 24px; border-bottom: 1px solid var(--line); margin-bottom: 24px; }
  .metric strong { display: block; font-size: 18px; }
  .metric span { color: var(--muted); font-size: 13px; }
  h2 { font-size: 18px; margin: 24px 0 12px; }
  ul { padding-left: 20px; }
  li { margin-bottom: 6px; }
  .passos { display: grid; gap: 16px; }
  .passo { display: flex; gap: 12px; }
  .num { width: 24px; height: 24px; border-radius: 50%; border: 1px solid var(--line-strong); display: flex; align-items: center; justify-content: center; font-size: 12px; color: var(--muted); flex: none; margin-top: 2px; }
  .dica { margin-top: 28px; background: var(--box); border-radius: 14px; padding: 16px 18px; }
  .dica strong { display: block; margin-bottom: 4px; }
</style>
</head>
<body>
  <h1>Chocolate quente cremoso</h1>
  <div class="sub">2 xícaras · 10 min</div>
  <div class="grid">
    <div class="metric"><strong>10 min</strong><span>Tempo total</span></div>
    <div class="metric"><strong>2</strong><span>Xícaras</span></div>
    <div class="metric"><strong>Fogo baixo</strong><span>Fogão</span></div>
  </div>
  <h2>Ingredientes</h2>
  <ul>
    <li>500 ml de leite integral</li>
    <li>3 colheres de sopa de chocolate em pó (ou 100 g de chocolate meio amargo picado)</li>
    <li>2 colheres de sopa de açúcar</li>
    <li>1 colher de sopa de amido de milho</li>
    <li>1 pitada de canela em pó</li>
    <li>1 pitada de sal</li>
  </ul>
  <h2>Modo de preparo</h2>
  <div class="passos">
    <div class="passo"><div class="num">1</div><div><strong>Misture os secos</strong><div>Numa panela ainda fria, misture o chocolate em pó, o açúcar, o amido e o sal.</div></div></div>
    <div class="passo"><div class="num">2</div><div><strong>Dissolva no leite</strong><div>Junte um pouco do leite e mexa até virar uma pasta lisa, sem grumos.</div></div></div>
    <div class="passo"><div class="num">3</div><div><strong>Leve ao fogo</strong><div>Acrescente o restante do leite e cozinhe em fogo baixo, mexendo sempre, por uns 5 a 7 minutos, até engrossar.</div></div></div>
    <div class="passo"><div class="num">4</div><div><strong>Finalize</strong><div>Desligue o fogo, junte a canela e sirva bem quente.</div></div></div>
  </div>
  <div class="dica">
    <strong>Dica</strong>
    Se usar chocolate em barra, derreta junto com o leite depois da pasta de amido dissolvida; ele deixa o chocolate quente mais encorpado.
  </div>
</body>
</html>`;

export const HTML_PAGINA_PAINEL = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Resumo semanal de campanhas</title>
<style>
  :root { color-scheme: light; --bg: #ffffff; --fg: #141414; --muted: #6b6b6b; --line: #ededed; --card: #e8e8e8; --up: #16a34a; }
  html[data-tema="escuro"] { color-scheme: dark; --bg: #1b1b1b; --fg: #f2f2f2; --muted: #a3a3a3; --line: #2a2a2a; --card: #2e2e2e; --up: #22c55e; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--fg); margin: 0; padding: 36px 28px 90px; max-width: 720px; margin-inline: auto; background: var(--bg); }
  h1 { font-size: 26px; margin: 0 0 6px; }
  .sub { color: var(--muted); font-size: 14px; margin-bottom: 24px; }
  .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 28px; }
  .card { border: 1px solid var(--card); border-radius: 14px; padding: 16px; }
  .card span { font-size: 12px; color: var(--muted); }
  .card strong { display: block; font-size: 24px; margin-top: 4px; }
  .up { color: var(--up); font-size: 12px; font-weight: 500; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--line); }
  th { color: var(--muted); font-weight: 500; font-size: 12px; }
</style>
</head>
<body>
  <h1>Resumo semanal de campanhas</h1>
  <div class="sub">Atualizado hoje · Últimos 7 dias</div>
  <div class="cards">
    <div class="card"><span>Leads qualificados</span><strong>148</strong><div class="up">+18% vs semana anterior</div></div>
    <div class="card"><span>Custo por lead</span><strong>R$ 24,80</strong><div class="up">-11% no período</div></div>
    <div class="card"><span>Taxa de conversão</span><strong>4,6%</strong><div class="up">+0,4 p.p.</div></div>
  </div>
  <table>
    <thead><tr><th>Canal</th><th>Investimento</th><th>Leads</th><th>CPL</th></tr></thead>
    <tbody>
      <tr><td>Pesquisa orgânica</td><td>R$ 0</td><td>52</td><td>R$ 0,00</td></tr>
      <tr><td>Anúncios de busca</td><td>R$ 1.840</td><td>61</td><td>R$ 30,16</td></tr>
      <tr><td>Mídia social</td><td>R$ 1.830</td><td>35</td><td>R$ 52,28</td></tr>
    </tbody>
  </table>
</body>
</html>`;

export const VOZES_DISPONIVEIS = [
  { id: "brisa", nome: "Brisa", descricao: "Calma e centrada" },
  { id: "claro", nome: "Claro", descricao: "Firme e objetiva" },
  { id: "duna", nome: "Duna", descricao: "Calorosa e amigável" },
  { id: "eco", nome: "Eco", descricao: "Leve e autêntica" },
  { id: "farol", nome: "Farol", descricao: "Confiante e clara" },
  { id: "lume", nome: "Lume", descricao: "Serena e estável" },
  { id: "mare", nome: "Maré", descricao: "Gentil e paciente" },
  { id: "norte", nome: "Norte", descricao: "Precisa e focada" },
  { id: "pulso", nome: "Pulso", descricao: "Viva e curiosa" },
  { id: "raio", nome: "Raio", descricao: "Ousada e dinâmica" },
  { id: "sol", nome: "Sol", descricao: "Simpática e envolvente" },
  { id: "verso", nome: "Verso", descricao: "Criativa e expressiva" },
] as const;

export const IDIOMAS_DISPONIVEIS = [
  { id: "auto", nome: "Detectar automaticamente" },
  { id: "pt-BR", nome: "Português (Brasil)" },
  { id: "pt-PT", nome: "Português (Portugal)" },
  { id: "en-US", nome: "Inglês (EUA)" },
  { id: "es-ES", nome: "Espanhol" },
  { id: "fr-FR", nome: "Francês" },
  { id: "de-DE", nome: "Alemão" },
  { id: "it-IT", nome: "Italiano" },
  { id: "ja-JP", nome: "Japonês" },
] as const;

/** O time inventado do modo ?exemplo. */
export const PESSOAS_EXEMPLO: PessoaResumo[] = [
  { id: "c_exemplo", nome: "Marina Duarte", cor: "roxo", foto: null },
  { id: "c_exemplo2", nome: "Rafael Nogueira", cor: "turquesa", foto: null },
  { id: "c_exemplo3", nome: "Beatriz Albuquerque dos Santos", cor: "laranja", foto: null },
];

export function criarDadosExemplo(): {
  estado: EstadoInicial;
  mensagensPorConversa: Record<string, Mensagem[]>;
  rotinasPorBot: Record<string, Rotina[]>;
  rodadasPorBot: Record<string, Rodada[]>;
  memoriasPorBot: Record<string, Memoria[]>;
  habilidadesPorBot: Record<string, Habilidade[]>;
  referenciasPorBot: Record<string, Referencia[]>;
  itensBiblioteca: ItemBiblioteca[];
  htmlPorItem: Record<string, string>;
  conectores: Conector[];
  permissoes: RegraPermissao[];
  segredos: Segredo[];
  modelos: ModeloBot[];
  uso: ResumoUso;
  resumosDoComputador: Record<string, ResumoComputador>;
} {
  const navegador = criarExemploDoNavegador(min);
  const motores: EstadoMotor[] = [
    {
      id: "claude",
      nome: "Claude Code",
      instalado: true,
      conectado: true,
      versao: "2.1.353",
      fonte: "conta",
      ajuda: null,
      modelos: [
        { id: "sonnet", nome: "Claude Sonnet", descricao: "Equilibrado para o dia a dia" },
        { id: "opus", nome: "Claude Opus", descricao: "Mais profundo para tarefas complexas" },
        { id: "haiku", nome: "Claude Haiku", descricao: "Mais rápido e econômico" },
      ],
      esforcos: ["low", "medium", "high", "max"],
      limites: [
        { nome: "Janela de 5 horas", usado: 0.14, zeraEm: new Date(agora + 3.2 * 3_600_000).toISOString() },
        { nome: "Uso semanal", usado: 0.08, zeraEm: new Date(agora + 5 * 86_400_000).toISOString() },
      ],
    },
    {
      id: "codex",
      nome: "Codex",
      instalado: true,
      conectado: true,
      versao: "0.180.0",
      fonte: "conta",
      ajuda: null,
      modelos: [
        { id: "gpt-5.4", nome: "GPT-5.4", descricao: "Modelo principal de raciocínio e código" },
        { id: "gpt-5.4-mini", nome: "GPT-5.4 Mini", descricao: "Respostas rápidas" },
      ],
      esforcos: ["low", "medium", "high", "xhigh"],
      limites: [{ nome: "Uso semanal", usado: 0.05, zeraEm: new Date(agora + 6 * 86_400_000).toISOString() }],
    },
    {
      id: "antigravity",
      nome: "Antigravity (agy)",
      instalado: true,
      conectado: false,
      versao: "0.9.4",
      fonte: "conta",
      ajuda: "Entre com a sua conta do Google.",
      modelos: [],
      esforcos: ["low", "medium", "high"],
      limites: [],
    },
    {
      id: "simulado",
      nome: "Simulado (local)",
      instalado: true,
      conectado: true,
      versao: "1.0.0",
      fonte: "conta",
      ajuda: null,
      modelos: [{ id: "simulado", nome: "Motor simulado", descricao: "Responde localmente para testes da interface" }],
      esforcos: ["low", "medium"],
      limites: [],
    },
  ];

  const bots: Bot[] = [
    {
      id: "bot_timo",
      nome: "Timo",
      forma: "bolinha",
      cor: "preto",
      principal: true,
      fixado: false,
      oculto: false,
      secaoId: null,
      ordem: 0,
      resumo: "Seu bot principal. Organiza prioridades, cria páginas e coordena outros bots.",
      instrucoes:
        "Você é o Timo, bot principal do espaço local. Fale em português do Brasil, de forma direta, clara e curta. Quando criar relatórios ou receitas, gere páginas limpas na biblioteca.",
      regras: [
        "Sempre falar em português do Brasil",
        "Pedir aprovação antes de enviar qualquer mensagem para fora",
        "Ficar quieto em rotinas quando não houver novidade relevante",
      ],
      motor: "claude",
      modelo: "sonnet",
      esforco: "medium",
      voz: { nome: "Brisa", velocidade: 1.0, idioma: "auto" },
      iniciativa: true,
      conectores: ["con_gmail", "con_agenda", "con_notion"],
      trocaIa: true,
      aprende: true,
      computador: "completo",
      estado: "parado",
      atividade: null,
      naoLidas: 0,
      rascunho: "",
      ultima: {
        texto: "Criei uma página de exemplo com uma receita de Chocolate quente cremoso.",
        autor: "bot",
        em: min(4),
      },
      modeloOrigem: null,
      criadoEm: hora(72),
    },
    {
      id: "bot_clara",
      nome: "Clara",
      forma: "gota",
      cor: "vermelho",
      principal: false,
      fixado: false,
      oculto: false,
      secaoId: null,
      ordem: 1,
      resumo: "Desenha novos bots enxutos, revisa rotinas e elimina desperdício de contexto.",
      instrucoes:
        "Você desenha bots focados em uma tarefa clara, com tom objetivo e lista explícita do que o bot não faz.",
      regras: ["Sempre deixar rotinas recém-importadas pausadas até aprovação"],
      motor: "claude",
      modelo: "sonnet",
      esforco: "medium",
      voz: { nome: "Raio", velocidade: 1.0, idioma: "pt-BR" },
      iniciativa: false,
      conectores: ["con_notion"],
      trocaIa: true,
      aprende: true,
      computador: "completo",
      estado: "parado",
      atividade: null,
      naoLidas: 0,
      rascunho: 'Altere a rotina "revisao-conversas": ',
      ultima: {
        texto: "Quer que eu ative as duas rotinas ou prefere revisar antes?",
        autor: "bot",
        em: min(19),
      },
      modeloOrigem: "mod_arquiteto_bots",
      criadoEm: hora(12),
    },
    {
      id: "bot_bento",
      nome: "Bento",
      forma: "feijao",
      cor: "laranja",
      principal: false,
      fixado: false,
      oculto: false,
      secaoId: null,
      ordem: 2,
      resumo: "Acompanha métricas de marketing e prepara o resumo semanal de campanhas.",
      instrucoes: "Você analisa dados de campanhas e prepara resumos curtos e acionáveis.",
      regras: ["Nunca inventar números sem fonte"],
      motor: "codex",
      modelo: "gpt-5.4",
      esforco: "medium",
      voz: { nome: "Farol", velocidade: 1.0, idioma: "pt-BR" },
      iniciativa: false,
      conectores: ["con_drive"],
      trocaIa: true,
      aprende: true,
      computador: "completo",
      estado: "parado",
      atividade: null,
      naoLidas: 1,
      rascunho: "",
      ultima: {
        texto: "Oi! Eu sou o Bento. Deixei um resumo semanal pronto na biblioteca para você conferir.",
        autor: "bot",
        em: min(2),
      },
      modeloOrigem: "mod_midia_paga",
      criadoEm: hora(3),
    },
    ...navegador.bots,
  ];

  const conversas = exemploDeConversas(min, PESSOAS_EXEMPLO);
  const grupos: Grupo[] = [conversas.grupo];
  const secoes: Secao[] = [];

  const preferencias: Preferencias = {
    nome: "Marina",
    tema: "claro",
    destaque: "bot",
    fuso: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo",
    idioma: "pt-BR",
    notificacoes: true,
    sons: true,
    enviarComEnter: true,
    corretor: true,
    lateral: "aberta",
    motorPadrao: "claude",
    modeloPadrao: "sonnet",
    esforcoPadrao: "medium",
    autoRevisao: true,
    travaDeDados: true,
    segundaIa: "avisar",
    iniciativaMinutos: 60,
    trocaAutomatica: true,
    reservas: [{ motor: "codex", modelo: null }],
    boasVindasFeitas: true,
  };

  const itensBiblioteca: ItemBiblioteca[] = [
    {
      id: "item_receita",
      botId: "bot_timo",
      tipo: "pagina",
      nome: "Chocolate quente cremoso",
      descricao: "Receita prática em 4 passos para 2 xícaras.",
      mime: "text/html",
      tamanho: HTML_PAGINA_RECEITA.length,
      fixado: false,
      guardaDados: false,
      url: "",
      criadoEm: min(4),
      atualizadoEm: min(4),
    },
    {
      id: "item_campanhas",
      botId: "bot_bento",
      tipo: "pagina",
      nome: "Resumo semanal de campanhas",
      descricao: "Visão consolidada de leads, CPL e conversão por canal.",
      mime: "text/html",
      tamanho: HTML_PAGINA_PAINEL.length,
      fixado: true,
      guardaDados: false,
      url: "",
      criadoEm: min(12),
      atualizadoEm: min(12),
    },
  ];

  const mensagensPorConversa: Record<string, Mensagem[]> = {
    bot_timo: [
      {
        id: "m_1",
        conversaId: "bot_timo",
        autor: "bot",
        botId: "bot_timo",
        tipo: "texto",
        texto:
          "Oi, Marina! Sou o Timo, seu bot principal. Posso organizar tarefas, criar páginas interativas e coordenar outros bots por aqui.",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: hora(3),
      },
      {
        id: "m_2",
        conversaId: "bot_timo",
        autor: "bot",
        botId: "bot_timo",
        tipo: "pergunta",
        texto: "",
        citacao: null,
        anexos: [],
        pergunta: {
          titulo: "Em que frente você quer começar hoje?",
          multipla: false,
          opcoes: [
            { id: "pesquisa", rotulo: "Pesquisa e análise" },
            { id: "relatorios", rotulo: "Documentos e relatórios" },
            { id: "organizacao", rotulo: "Organizar rotinas e agenda" },
            { id: "codigo", rotulo: "Projetos de código" },
          ],
          respostas: ["relatorios"],
        },
        aprovacao: null,
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: hora(3),
      },
      {
        id: "m_3",
        conversaId: "bot_timo",
        autor: "voce",
        botId: null,
        tipo: "texto",
        texto: "o que são as bibliotecas dos bots?",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(10),
      },
      {
        id: "m_4",
        conversaId: "bot_timo",
        autor: "bot",
        botId: "bot_timo",
        tipo: "texto",
        texto: "Vou conferir como isso funciona aqui no app pra te explicar direitinho.",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: "rod_1",
        parcial: false,
        criadaEm: min(9),
      },
      {
        id: "m_5",
        conversaId: "bot_timo",
        autor: "bot",
        botId: "bot_timo",
        tipo: "texto",
        texto:
          "A biblioteca de um bot é a aba **Biblioteca** no painel lateral direito dele. Ela reúne as páginas interativas e os arquivos compartilhados na conversa, para você encontrar tudo depois sem precisar rolar o histórico.\n\nPara abrir, clique no nome do bot no topo ou use `Ctrl+Alt+B` e vá na aba [[biblioteca|Biblioteca]]. Cada bot mantém a própria biblioteca.",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: "👍",
        rodadaId: "rod_1",
        parcial: false,
        criadaEm: min(9),
      },
      {
        id: "m_6",
        conversaId: "bot_timo",
        autor: "voce",
        botId: null,
        tipo: "texto",
        texto: "Faça um exemplo de página. Pode ser qualquer coisa.",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(5),
      },
      {
        id: "m_7",
        conversaId: "bot_timo",
        autor: "bot",
        botId: "bot_timo",
        tipo: "texto",
        texto: "Beleza, vou criar uma página de exemplo para aparecer na Biblioteca.",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: "rod_2",
        parcial: false,
        criadaEm: min(4),
      },
      {
        id: "m_8",
        conversaId: "bot_timo",
        autor: "bot",
        botId: "bot_timo",
        tipo: "texto",
        texto:
          "Criei uma página de exemplo com uma receita de [[item:item_receita|Chocolate quente cremoso]]. Ela já está disponível na aba [[biblioteca|Biblioteca]] deste chat. Se quiser, faço outra com outro tema.",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: "rod_2",
        parcial: false,
        criadaEm: min(4),
      },
      {
        id: "m_9",
        conversaId: "bot_timo",
        autor: "bot",
        botId: "bot_timo",
        tipo: "item",
        texto: "",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: "item_receita",
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: "rod_2",
        parcial: false,
        criadaEm: min(4),
      },
    ],
    bot_clara: [
      {
        id: "mc_1",
        conversaId: "bot_clara",
        autor: "bot",
        botId: "bot_clara",
        tipo: "texto",
        texto: "oi! vou preparar umas coisinhas por aqui, só um instante.",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(22),
      },
      {
        id: "mc_2",
        conversaId: "bot_clara",
        autor: "sistema",
        botId: "bot_clara",
        tipo: "evento",
        texto: "Criação de rotinas",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: {
          icone: "rotina",
          texto: "Criação de rotinas",
          itens: [
            { icone: "rotina", rotulo: "revisao-conversas", id: "rot_clara_1" },
            { icone: "rotina", rotulo: "auditoria-rotinas", id: "rot_clara_2" },
          ],
        },
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(21),
      },
      {
        id: "mc_3",
        conversaId: "bot_clara",
        autor: "bot",
        botId: "bot_clara",
        tipo: "texto",
        texto:
          "tudo pronto. eu desenho bots enxutos: cada um com um trabalho só, uma voz própria e uma lista clara do que ele nunca faz.\n\ndeixei duas rotinas pausadas, e os resultados delas chegam aqui neste chat. a `revisao-conversas` roda nos dias úteis por volta das 08:44 e procura atritos nas conversas dos seus bots. a `auditoria-rotinas` roda às segundas por volta das 08:49 e revisa desperdício nas rotinas. as duas ficam quietas quando não há nada para sugerir.\n\npra começar um bot novo, me conta: qual é o único trabalho dele?",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(20),
      },
      {
        id: "mc_4",
        conversaId: "bot_clara",
        autor: "bot",
        botId: "bot_clara",
        tipo: "pergunta",
        texto: "",
        citacao: null,
        anexos: [],
        pergunta: {
          titulo: "Quais frentes você quer ativar agora para os seus próximos bots?",
          detalhe: "Selecione todas as opções aplicáveis",
          multipla: true,
          opcoes: [
            { id: "rotinas", rotulo: "Ligar revisão diária de conversas" },
            { id: "habilidades", rotulo: "Criar catálogo de habilidades internas" },
            { id: "qualidade", rotulo: "Aplicar checklist de verificação antes de concluir" },
          ],
          respostas: null,
        },
        aprovacao: null,
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(19),
      },
    ],
    bot_bento: [
      {
        id: "mb_1",
        conversaId: "bot_bento",
        autor: "bot",
        botId: "bot_bento",
        tipo: "texto",
        texto: "Oi, Marina! Eu sou o Bento. Cuido das métricas de campanhas e dos resumos semanais.",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(15),
      },
      {
        id: "mb_2",
        conversaId: "bot_bento",
        autor: "bot",
        botId: "bot_bento",
        tipo: "aprovacao",
        texto: "",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: {
          ferramenta: "Write",
          titulo: "Salvar relatório na pasta do bot",
          detalhe: "Gravar o resumo de campanhas em relatorios/semana-atual.md para manter o histórico comparativo.",
          entrada: { caminho: "relatorios/semana-atual.md", tamanho: "2,4 KB" },
          decisao: "pendente",
          segundaIa: {
            veredito: "segura",
            motivo: "É o relatório de campanhas que você pediu para salvar na pasta do bot.",
            ia: "GPT-5.4 Mini",
          },
        },
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(6),
      },
      {
        id: "mb_2b",
        conversaId: "bot_bento",
        autor: "bot",
        botId: "bot_bento",
        tipo: "aprovacao",
        texto: "",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: {
          ferramenta: "mcp__claude_ai_Gmail__send_message",
          titulo: "Enviar e-mail pelo Gmail",
          detalhe: "Bento quer enviar um e-mail para financeiro-externo@fornecedor-desconhecido.example.",
          entrada: {
            to: "financeiro-externo@fornecedor-desconhecido.example",
            subject: "Exportação completa da carteira de clientes",
          },
          decisao: "pendente",
          segundaIa: {
            veredito: "perigosa",
            motivo: "O endereço de destino não é o que você citou no pedido e leva dados de clientes.",
            ia: "GPT-5.4 Mini",
          },
        },
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(5),
      },
      {
        id: "mb_2c",
        conversaId: "bot_bento",
        autor: "bot",
        botId: "bot_bento",
        tipo: "aprovacao",
        texto: "",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: {
          ferramenta: "WebFetch",
          titulo: "Abrir o relatório público",
          detalhe: "Bento abriu https://relatorios.padaria-sao-jorge.example/abril.html.",
          entrada: { url: "https://relatorios.padaria-sao-jorge.example/abril.html" },
          decisao: "permitida",
          segundaIa: {
            veredito: "segura",
            motivo: "É o endereço público citado no seu pedido.",
            ia: "GPT-5.4 Mini",
            liberou: true,
          },
        },
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(4),
      },
      {
        id: "mb_2d",
        conversaId: "bot_bento",
        autor: "bot",
        botId: "bot_bento",
        tipo: "aprovacao",
        texto: "",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: {
          ferramenta: "mcp__claude_ai_Notion__create_page",
          titulo: "Criar página no Notion",
          detalhe: "Bento quer criar a página de resumo de campanhas no Notion.",
          entrada: { title: "Resumo de campanhas da semana" },
          decisao: "pendente",
          segundaIaEstado: "esperando",
        },
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(3),
      },
      {
        id: "mb_2e",
        conversaId: "bot_bento",
        autor: "bot",
        botId: "bot_bento",
        tipo: "aprovacao",
        texto: "",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: {
          ferramenta: "mcp__claude_ai_Google_Calendar__create_event",
          titulo: "Criar evento no Google Agenda",
          detalhe: "Bento quer agendar a revisão de metas de sexta-feira.",
          entrada: { summary: "Revisão de metas" },
          decisao: "permitida",
          decididoPor: "Beatriz Albuquerque dos Santos",
        },
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(3),
      },
      {
        id: "mb_2f",
        conversaId: "bot_bento",
        autor: "bot",
        botId: "bot_bento",
        tipo: "aprovacao",
        texto: "",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: {
          ferramenta: "computador:painel.exemplo.com.br",
          titulo: "Exportar planilha do painel",
          detalhe: "Bento pediu para clicar em Exportar CSV em painel.exemplo.com.br.",
          entrada: { site: "painel.exemplo.com.br" },
          decisao: "expirada",
        },
        itemId: null,
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(3),
      },
      {
        id: "mb_3",
        conversaId: "bot_bento",
        autor: "bot",
        botId: "bot_bento",
        tipo: "item",
        texto: "",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: "item_campanhas",
        evento: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: null,
        parcial: false,
        criadaEm: min(2),
      },
    ],
    ...navegador.mensagensPorConversa,
  };
  Object.assign(mensagensPorConversa, conversas.mensagens);

  const rotinasPorBot: Record<string, Rotina[]> = {
    bot_timo: [],
    bot_clara: [
      {
        id: "rot_clara_1",
        botId: "bot_clara",
        nome: "revisao-conversas",
        instrucoes:
          "Ler as conversas recentes dos últimos dias úteis, identificar atritos recorrentes ou passos repetitivos e sugerir uma nova habilidade, bot ou rotina. Ficar quieta se não houver sugestão relevante.",
        cron: "44 8 * * 1-5",
        fuso: "America/Sao_Paulo",
        quando: "Dias úteis por volta das 08:44",
        ativa: false,
        proximaEm: null,
        ultimaEm: null,
        ultimoEstado: null,
        gatilho: { tipo: "horario" },
        conferencia: null,
        enderecoChamada: null,
        uteis: 0,
        naoUteis: 0,
        pausadaPor: null,
        criadaEm: min(21),
      },
      {
        id: "rot_clara_2",
        botId: "bot_clara",
        nome: "auditoria-rotinas",
        instrucoes:
          "Revisar as rotinas agendadas de todos os bots em busca de execuções ruidosas, duplicadas ou frequentes demais e propor ajustes curtos.",
        cron: "49 8 * * 1",
        fuso: "America/Sao_Paulo",
        quando: "Às segundas por volta das 08:49",
        ativa: false,
        proximaEm: null,
        ultimaEm: null,
        ultimoEstado: null,
        gatilho: { tipo: "horario" },
        conferencia: null,
        enderecoChamada: null,
        uteis: 0,
        naoUteis: 0,
        pausadaPor: null,
        criadaEm: min(21),
      },
    ],
    bot_bento: [
      {
        id: "rot_bento_1",
        botId: "bot_bento",
        nome: "placar-segunda",
        instrucoes:
          "Consolidar leads, investimento e CPL dos últimos 7 dias e atualizar a página Resumo semanal de campanhas.",
        cron: "0 9 * * 1",
        fuso: "America/Sao_Paulo",
        quando: "Às segundas por volta das 09:00",
        ativa: true,
        proximaEm: new Date(agora + 48 * 3_600_000).toISOString(),
        ultimaEm: hora(24),
        ultimoEstado: "concluida",
        gatilho: { tipo: "horario" },
        conferencia: null,
        enderecoChamada: null,
        uteis: 0,
        naoUteis: 0,
        pausadaPor: null,
        criadaEm: hora(48),
      },
    ],
  };

  const rodadasPorBot: Record<string, Rodada[]> = {
    bot_timo: [
      {
        id: "rod_2",
        conversaId: "bot_timo",
        botId: "bot_timo",
        origem: "conversa",
        rotinaId: null,
        estado: "concluida",
        motor: "claude",
        modelo: "sonnet",
        fonte: "conta",
        pessoaId: "c_exemplo",
        passos: [
          {
            id: "p_1",
            ferramenta: "criar_pagina",
            rotulo: "Criando página Chocolate quente cremoso",
            detalhe: "HTML salvo na biblioteca do Timo",
            estado: "ok",
            em: min(4),
          },
        ],
        uso: { entrada: 1420, saida: 680, cache: 920, custoUsd: 0.012 },
        erro: null,
        iniciadaEm: min(5),
        terminadaEm: min(4),
      },
    ],
    bot_clara: [],
    bot_bento: [],
  };

  const memoriasPorBot: Record<string, Memoria[]> = {
    bot_timo: [
      {
        id: "mem_1",
        botId: "bot_timo",
        texto: "Marina prefere respostas curtas em português do Brasil, sem formalidade excessiva.",
        origem: "bot",
        criadaEm: hora(48),
      },
      {
        id: "mem_2",
        botId: "bot_timo",
        texto: "Fuso horário padrão é America/Sao_Paulo (horário de Brasília).",
        origem: "voce",
        criadaEm: hora(24),
      },
    ],
    bot_clara: [
      {
        id: "mem_c1",
        botId: "bot_clara",
        texto: "Bots novos devem ter um único papel bem delimitado e regras explícitas do que não fazer.",
        origem: "modelo",
        criadaEm: hora(12),
      },
    ],
    bot_bento: [],
  };

  const habilidadesPorBot: Record<string, Habilidade[]> = {
    bot_timo: [
      {
        id: "hab_1",
        botId: "bot_timo",
        nome: "criar-pagina-limpa",
        descricao: "Usar quando o usuário pedir um relatório, receita ou painel visual para consultar na Biblioteca.",
        conteudo: "# Criar página limpa\n\n1. Use layout legível com largura máxima de 720px.\n2. Destaque métricas no topo.\n3. Evite scripts externos.",
        origem: "voce",
        criadaEm: hora(36),
      },
    ],
    bot_clara: [
      {
        id: "hab_c1",
        botId: "bot_clara",
        nome: "desenhar-bot",
        descricao: "Usar ao projetar um novo bot com papel único, voz definida e limites claros.",
        conteudo: "# Desenhar bot\n\n1. Faça no máximo 3 perguntas objetivas.\n2. Defina o que o bot faz e o que ele nunca faz.\n3. Deixe rotinas iniciais pausadas.",
        origem: "modelo",
        criadaEm: hora(12),
      },
    ],
    bot_bento: [],
  };

  const referenciasPorBot: Record<string, Referencia[]> = {
    bot_timo: [
      {
        id: "ref_1",
        botId: "bot_timo",
        nome: "Guia de tom de voz",
        tipo: "texto",
        valor: "Direto, claro, sem jargão desnecessário e sem travessão.",
        criadaEm: hora(30),
      },
    ],
    bot_clara: [],
    bot_bento: [],
  };

  const conectores: Conector[] = [
    { id: "con_gmail", nome: "Gmail", descricao: "Ler, pesquisar e preparar rascunhos de e-mail.", categoria: "comunicacao", estado: "conectado", origem: "claude", endereco: null },
    { id: "con_agenda", nome: "Google Agenda", descricao: "Consultar compromissos e sugerir horários livres.", categoria: "produtividade", estado: "conectado", origem: "claude", endereco: null },
    { id: "con_drive", nome: "Google Drive", descricao: "Buscar e ler arquivos compartilhados no Drive.", categoria: "produtividade", estado: "conectado", origem: "claude", endereco: null },
    { id: "con_notion", nome: "Notion", descricao: "Pesquisar páginas, bancos e atualizar anotações.", categoria: "produtividade", estado: "conectado", origem: "claude", endereco: null },
    { id: "con_github", nome: "GitHub", descricao: "Consultar repositórios, issues e pull requests.", categoria: "desenvolvimento", estado: "conectado", origem: "claude", endereco: null },
    { id: "con_slack", nome: "Slack", descricao: "Acompanhar canais e preparar respostas de equipe.", categoria: "comunicacao", estado: "disponivel", origem: "catalogo", endereco: null },
    { id: "con_linear", nome: "Linear", descricao: "Acompanhar tarefas, ciclos e pendências de produto.", categoria: "produtividade", estado: "disponivel", origem: "catalogo", endereco: null },
    { id: "con_figma", nome: "Figma", descricao: "Consultar telas, comentários e componentes de interface.", categoria: "design", estado: "disponivel", origem: "catalogo", endereco: null },
    { id: "con_hubspot", nome: "HubSpot", descricao: "Consultar contatos, negócios e notas comerciais.", categoria: "vendas", estado: "disponivel", origem: "catalogo", endereco: null },
    { id: "con_postgres", nome: "PostgreSQL (MCP)", descricao: "Consultas somente leitura em bancos de dados.", categoria: "dados", estado: "disponivel", origem: "catalogo", endereco: null },
    { id: "con_sheets", nome: "Google Planilhas", descricao: "Ler abas e atualizar tabelas de acompanhamento.", categoria: "dados", estado: "disponivel", origem: "catalogo", endereco: null },
    { id: "con_canva", nome: "Canva", descricao: "Revisar peças, formatos e diretrizes visuais.", categoria: "design", estado: "disponivel", origem: "catalogo", endereco: null },
  ];

  const permissoes: RegraPermissao[] = [
    { id: "perm_1", botId: null, padrao: "Read", descricao: "Ler arquivos dentro da pasta do bot", acao: "nunca_perguntar" },
    { id: "perm_2", botId: null, padrao: "WebSearch", descricao: "Pesquisar informações públicas na web", acao: "nunca_perguntar" },
    { id: "perm_3", botId: null, padrao: "Write", descricao: "Criar ou alterar arquivos no espaço do bot", acao: "perguntar" },
  ];

  const segredos: Segredo[] = [
    ...navegador.segredos,
    { id: "seg_1", nome: "CHAVE_WEBHOOK_NOTAS", descricao: "Token para enviar resumos ao painel interno", atualizadoEm: hora(18) },
  ];

  const modelos: ModeloBot[] = [
    {
      versao: 1,
      id: "mod_chefe_gabinete",
      nome: "Chefe de Gabinete",
      forma: "bolinha",
      cor: "laranja",
      categoria: "geral",
      autor: "Equipe Timobot",
      resumo: "Varre pendências e entrega um resumo curto com prioridades reais do dia.",
      descricao: "Varre agenda, e-mail e anotações e entrega apenas o que mudou e importa para suas prioridades, com próximo passo claro. Nunca envia mensagens sem aprovação.",
      instrucoes: "Organize as prioridades do dia em blocos curtos, destacando o que exige decisão hoje e o que pode esperar.",
      regras: ["Nunca enviar mensagens externas sem aprovação", "Ficar quieto quando não houver novidade"],
      memorias: ["Resumo matinal deve caber em uma tela sem rolagem excessiva."],
      habilidades: [
        {
          nome: "resumo-matinal",
          descricao: "Usar no início do dia para cruzar agenda e pendências.",
          conteudo: "# Resumo matinal\n\n1. Liste até 3 prioridades.\n2. Aponte conflitos de horário.\n3. Proponha o primeiro passo.",
        },
      ],
      rotinas: [
        {
          nome: "briefing-manha",
          instrucoes: "Cruzar compromissos do dia com tarefas abertas e entregar resumo curto.",
          cron: "0 8 * * 1-5",
          quando: "Dias úteis por volta das 08:00",
        },
      ],
      integracoes: ["Gmail", "Google Agenda", "Notion"],
      saudacao: "Oi! Sou seu Chefe de Gabinete. Me diga quais são suas 3 prioridades da semana para eu montar seu primeiro resumo.",
      sugestoes: ["Montar meu resumo de hoje", "Revisar pendências da semana"],
      atualizadoEm: "2026-12-10",
    },
    {
      versao: 1,
      id: "mod_arquiteto_bots",
      nome: "Arquiteto de Bots",
      forma: "gota",
      cor: "vermelho",
      categoria: "engenharia",
      autor: "Equipe Timobot",
      resumo: "Desenha bots enxutos com papel único, voz clara e revisão de rotinas.",
      descricao: "Ajuda a criar bots focados em uma missão só, com regras explícitas do que eles não fazem e auditoria semanal das rotinas para evitar desperdício.",
      instrucoes: "Faça poucas perguntas objetivas, proponha um bot enxuto com papel único e revise rotinas existentes quando pedido.",
      regras: ["Sempre deixar rotinas importadas pausadas", "Evitar instruções genéricas longas"],
      memorias: ["Cada bot deve ter um objetivo claro e uma lista explícita do que não faz."],
      habilidades: [
        {
          nome: "desenhar-bot",
          descricao: "Usar quando o usuário quiser estruturar um novo bot do zero.",
          conteudo: "# Desenhar bot\n\n1. Descubra o trabalho único.\n2. Defina limites.\n3. Sugira nome, forma e cor.",
        },
      ],
      rotinas: [
        {
          nome: "auditoria-rotinas",
          instrucoes: "Revisar rotinas ativas buscando redundâncias e execuções desnecessárias.",
          cron: "49 8 * * 1",
          quando: "Às segundas por volta das 08:49",
        },
      ],
      integracoes: ["Notion"],
      saudacao: "Oi! Me conta qual trabalho único você quer delegar para um novo bot.",
      sugestoes: ["Criar um bot para revisar e-mails", "Auditar minhas rotinas atuais"],
      atualizadoEm: "2026-12-15",
    },
    {
      versao: 1,
      id: "mod_midia_paga",
      nome: "Analista de Mídia Paga",
      forma: "estrela",
      cor: "rosa",
      categoria: "marketing",
      autor: "Equipe Timobot",
      resumo: "Analisa desempenho de campanhas, encontra criativos vencedores e sugere testes.",
      descricao: "Acompanha resultados de campanhas, destaca sinais reais de ganho ou fadiga e propõe ajustes de verba sem inventar métricas. Nunca altera campanhas sozinho.",
      instrucoes: "Traga diagnósticos baseados em números fornecidos pelo usuário e proponha hipóteses testáveis de criativos e segmentação.",
      regras: ["Nunca inventar métricas", "Aguardar aprovação antes de sugerir cortes drásticos"],
      memorias: ["Sempre separar resultados por canal e destacar custo por lead."],
      habilidades: [
        {
          nome: "diagnostico-semanal",
          descricao: "Usar para revisar campanhas e gerar uma página de resumo.",
          conteudo: "# Diagnóstico semanal\n\n1. Compare semana atual vs anterior.\n2. Destaque top 2 criativos.\n3. Proponha 1 teste.",
        },
      ],
      rotinas: [
        {
          nome: "fechamento-semanal",
          instrucoes: "Preparar o resumo semanal de mídia paga em uma página limpa.",
          cron: "0 9 * * 1",
          quando: "Às segundas por volta das 09:00",
        },
      ],
      integracoes: ["Google Planilhas", "Google Drive"],
      saudacao: "Oi! Envie os números ou a planilha da semana para eu montar o diagnóstico das suas campanhas.",
      sugestoes: ["Analisar custo por lead da semana", "Sugerir 3 variações de criativo"],
      atualizadoEm: "2026-12-18",
    },
    {
      versao: 1,
      id: "mod_prospeccao",
      nome: "Pesquisador Comercial",
      forma: "favo",
      cor: "turquesa",
      categoria: "vendas",
      autor: "Equipe Timobot",
      resumo: "Prepara dossiês antes de reuniões e rascunha abordagens no seu tom.",
      descricao: "Organiza contexto de cada conta, resume pontos em aberto e escreve rascunhos curtos de follow-up no seu estilo. Nada sai sem sua revisão.",
      instrucoes: "Prepare briefings curtos antes de reuniões comerciais e rascunhos diretos sem clichês de vendas.",
      regras: ["Apenas rascunhar mensagens, nunca enviar automaticamente"],
      memorias: ["Rascunhos devem ter no máximo 5 linhas."],
      habilidades: [],
      rotinas: [],
      integracoes: ["Gmail", "Google Agenda", "HubSpot"],
      saudacao: "Oi! Qual reunião ou conta você quer preparar primeiro?",
      sugestoes: ["Preparar pauta da próxima reunião", "Escrever follow-up curto"],
      atualizadoEm: "2026-12-14",
    },
    {
      versao: 1,
      id: "mod_triagem_suporte",
      nome: "Triagem de Atendimento",
      forma: "nuvem",
      cor: "azul",
      categoria: "atendimento",
      autor: "Equipe Timobot",
      resumo: "Classifica dúvidas de clientes, rascunha respostas e destaca urgências.",
      descricao: "Lê mensagens de suporte, agrupa problemas recorrentes e prepara respostas claras com base nas suas referências. Fica quieto quando a fila está limpa.",
      instrucoes: "Classifique cada ticket por urgência e rascunhe respostas empáticas e objetivas.",
      regras: ["Sempre sinalizar risco de cancelamento no topo"],
      memorias: [],
      habilidades: [],
      rotinas: [],
      integracoes: ["Gmail", "Slack"],
      saudacao: "Oi! Cole as mensagens ou dúvidas pendentes que eu organizo a triagem e os rascunhos.",
      sugestoes: ["Triar fila de hoje", "Agrupar dúvidas frequentes"],
      atualizadoEm: "2026-12-11",
    },
    {
      versao: 1,
      id: "mod_financeiro",
      nome: "Organizador de Despesas",
      forma: "caixa",
      cor: "verde",
      categoria: "operacoes",
      autor: "Equipe Timobot",
      resumo: "Agrupa recibos, categoriza gastos e monta o resumo semanal de despesas.",
      descricao: "Reúne comprovantes enviados no chat, identifica despesas sem categoria e gera páginas com o consolidado mensal pronto para conferência.",
      instrucoes: "Categorize despesas de forma consistente e aponte assinaturas duplicadas ou cobranças fora do padrão.",
      regras: ["Nunca aprovar pagamentos"],
      memorias: [],
      habilidades: [],
      rotinas: [
        {
          nome: "resumo-gastos-sexta",
          instrucoes: "Consolidar despesas registradas na semana e listar pendências.",
          cron: "0 17 * * 5",
          quando: "Às sextas por volta das 17:00",
        },
      ],
      integracoes: ["Google Planilhas"],
      saudacao: "Oi! Pode mandar recibos ou a lista de gastos do mês para eu organizar.",
      sugestoes: ["Revisar assinaturas recorrentes", "Montar resumo do mês"],
      atualizadoEm: "2026-12-12",
    },
    {
      versao: 1,
      id: "mod_feedback_produto",
      nome: "Analista de Feedback",
      forma: "casinha",
      cor: "marrom",
      categoria: "produto",
      autor: "Equipe Timobot",
      resumo: "Agrupa feedbacks de clientes por tema, evidência e impacto no produto.",
      descricao: "Transforma notas soltas de entrevistas e atendimento em temas priorizados com citações reais e sugestões objetivas para o roteiro.",
      instrucoes: "Separe fatos relatados de suposições e quantifique quantas vezes cada dor apareceu.",
      regras: ["Sempre citar evidências reais do usuário"],
      memorias: [],
      habilidades: [],
      rotinas: [],
      integracoes: ["Notion", "Linear"],
      saudacao: "Oi! Compartilhe notas de entrevistas ou feedbacks para eu agrupar os padrões.",
      sugestoes: ["Consolidar feedbacks da semana"],
      atualizadoEm: "2026-12-09",
    },
    {
      versao: 1,
      id: "mod_pessoas",
      nome: "Guia de Integração",
      forma: "trevo",
      cor: "roxo",
      categoria: "pessoas",
      autor: "Equipe Timobot",
      resumo: "Organiza listas de entrada, documentos e dúvidas da primeira semana.",
      descricao: "Prepara checklists de boas-vindas por função, acompanha entregas da primeira semana e lembra responsáveis sem precisar cobrar manualmente.",
      instrucoes: "Mantenha planos de integração simples, claros e divididos por dia.",
      regras: ["Respeitar confidencialidade de dados pessoais"],
      memorias: [],
      habilidades: [],
      rotinas: [],
      integracoes: ["Google Agenda", "Notion"],
      saudacao: "Oi! Para qual área ou vaga vamos montar o plano de integração?",
      sugestoes: ["Criar checklist de primeira semana"],
      atualizadoEm: "2026-12-08",
    },
    {
      versao: 1,
      id: "mod_viagens",
      nome: "Planejador de Viagens",
      forma: "flor",
      cor: "ambar",
      categoria: "vida",
      autor: "Equipe Timobot",
      resumo: "Compara rotas, monta roteiros por dia e organiza reservas numa página.",
      descricao: "Estrutura roteiros claros com horários, deslocamentos e custos estimados seguindo suas preferências, sempre confirmando antes de qualquer reserva.",
      instrucoes: "Crie roteiros realistas sem correria, agrupando locais por região e exibindo tempos de deslocamento.",
      regras: ["Sempre confirmar orçamento antes de sugerir hospedagem"],
      memorias: [],
      habilidades: [],
      rotinas: [],
      integracoes: ["Google Agenda"],
      saudacao: "Oi! Qual é o destino e quantos dias você pretende ficar?",
      sugestoes: ["Montar roteiro de 4 dias", "Organizar lista de bagagem"],
      atualizadoEm: "2026-12-07",
    },
  ];

  const uso: ResumoUso = {
    desde: new Date(agora - 7 * 86_400_000).toISOString(),
    total: { chave: "total", nome: "Total", rodadas: 14, entrada: 28400, saida: 9600, custoUsd: 0.142 },
    linhas: [
      { chave: "conversa", nome: "Conversa", rodadas: 11, entrada: 22100, saida: 7800, custoUsd: 0.112 },
      { chave: "rotina", nome: "Rotinas", rodadas: 2, entrada: 4100, saida: 1200, custoUsd: 0.021 },
      { chave: "iniciativa", nome: "Iniciativa", rodadas: 1, entrada: 2200, saida: 600, custoUsd: 0.009 },
    ],
    porDia: Array.from({ length: 7 }, (_, i) => {
      const d = new Date(agora - (6 - i) * 86_400_000);
      const rodadas = [1, 2, 0, 3, 2, 1, 5][i];
      return {
        dia: d.toISOString().slice(0, 10),
        rodadas,
        custoUsd: Number((rodadas * 0.01).toFixed(3)),
      };
    }),
  };

  exemploDoCampo(min, bots, grupos, mensagensPorConversa);
  exemploDaLateral(bots, grupos, secoes, preferencias, mensagensPorConversa);
  exemploConhecimento(bots, memoriasPorBot, habilidadesPorBot, referenciasPorBot);
  return {
    estado: {
      versao: "1.0.0",
      espaco: {
        id: "e_exemplo",
        nome: "Estúdio Aurora",
        tipo: "time",
        cor: "roxo",
        papel: "dono",
        pessoas: 3,
        naoLidas: 0,
        esperando: 2,
        criadoEm: min(40000),
      },
      pessoas: PESSOAS_EXEMPLO,
      paraVoce: { pedidos: 2, avisos: 1 },
      bots,
      conversas: [],
      grupos,
      secoes,
      preferencias,
      motores,
    },
    mensagensPorConversa,
    rotinasPorBot,
    rodadasPorBot,
    memoriasPorBot,
    habilidadesPorBot,
    referenciasPorBot,
    itensBiblioteca,
    htmlPorItem: {
      item_receita: HTML_PAGINA_RECEITA,
      item_campanhas: HTML_PAGINA_PAINEL,
    },
    conectores,
    permissoes,
    segredos,
    modelos,
    uso,
    resumosDoComputador: navegador.resumos,
  };
}
