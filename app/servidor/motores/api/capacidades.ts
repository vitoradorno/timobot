import type { Esforco } from "../../../compartilhado/tipos.ts";

/**
 * O que cada família do Claude aceita. A API recusa o pedido inteiro quando chega um campo que o modelo não conhece,
 * então é aqui, e só aqui, que se decide o que mandar.
 * Fonte: guia de modelos e de migração da API do Claude (versão 2026-10-21).
 */
export interface CapacidadesClaude {
  /** raciocínio que o próprio modelo dosa */
  raciocinio: boolean;
  esforcos: Esforco[];
  /** recados curtos entre uma ferramenta e outra chegam à parte e precisam ser pedidos */
  recados: boolean;
  /** quando a trava de segurança do modelo recusa por engano, a API tenta outro modelo na mesma chamada */
  reserva: boolean;
  saidaMaxima: number;
  janela: number;
}

const TODOS: Esforco[] = ["low", "medium", "high", "xhigh", "max"];
const MILHAO = 1_000_000;

const FAMILIAS: Array<[RegExp, CapacidadesClaude]> = [
  [
    /claude-(fable|mythos)-5/i,
    { raciocinio: true, esforcos: TODOS, recados: true, reserva: true, saidaMaxima: 64_000, janela: MILHAO },
  ],
  [
    /claude-(opus|sonnet)-5[-.][5-9]/i,
    { raciocinio: true, esforcos: TODOS, recados: true, reserva: true, saidaMaxima: 64_000, janela: MILHAO },
  ],
  [
    /claude-opus-5/i,
    { raciocinio: true, esforcos: TODOS, recados: false, reserva: true, saidaMaxima: 64_000, janela: MILHAO },
  ],
  [
    /claude-(sonnet|haiku)-5/i,
    { raciocinio: true, esforcos: TODOS, recados: false, reserva: false, saidaMaxima: 64_000, janela: MILHAO },
  ],
  [
    /claude-opus-4[-.][78]/i,
    { raciocinio: true, esforcos: TODOS, recados: false, reserva: false, saidaMaxima: 64_000, janela: MILHAO },
  ],
  [
    /claude-(opus|sonnet)-4[-.]6/i,
    {
      raciocinio: true,
      esforcos: ["low", "medium", "high", "max"],
      recados: false,
      reserva: false,
      saidaMaxima: 64_000,
      janela: MILHAO,
    },
  ],
  [
    /claude-opus-4[-.]5/i,
    {
      raciocinio: false,
      esforcos: ["low", "medium", "high"],
      recados: false,
      reserva: false,
      saidaMaxima: 32_000,
      janela: 200_000,
    },
  ],
  [
    /claude-(sonnet|haiku)-4/i,
    { raciocinio: false, esforcos: [], recados: false, reserva: false, saidaMaxima: 32_000, janela: 200_000 },
  ],
  [
    /claude-opus-4/i,
    { raciocinio: false, esforcos: [], recados: false, reserva: false, saidaMaxima: 32_000, janela: 200_000 },
  ],
];

/** Modelo que ainda não está na tabela: pede só o básico, que todo Claude aceita. */
const DESCONHECIDO: CapacidadesClaude = {
  raciocinio: false,
  esforcos: [],
  recados: false,
  reserva: false,
  saidaMaxima: 8_192,
  janela: 200_000,
};

export function capacidadesClaude(modelo: string): CapacidadesClaude {
  for (const [padrao, dados] of FAMILIAS) {
    if (padrao.test(modelo)) return dados;
  }
  return DESCONHECIDO;
}

export { ajustarEsforco as esforcoAceito } from "../esforco.ts";

export interface PrecoClaude {
  entrada: number;
  saida: number;
  cacheLido: number;
}

/** US$ por milhão de tokens, preço direto da Anthropic em 2026-11. Só para estimar o gasto na tela. */
const PRECOS: Array<[RegExp, PrecoClaude]> = [
  [/claude-(fable|mythos)-5[-.][2-9]/i, { entrada: 8, saida: 40, cacheLido: 0.2 }],
  [/claude-(fable|mythos)-5/i, { entrada: 10, saida: 50, cacheLido: 1 }],
  [/claude-opus-5[-.][5-9]/i, { entrada: 4, saida: 20, cacheLido: 0.2 }],
  [/claude-opus-(5|4[-.][5-8])/i, { entrada: 5, saida: 25, cacheLido: 0.5 }],
  [/claude-sonnet-5[-.][5-9]/i, { entrada: 2, saida: 10, cacheLido: 0.1 }],
  [/claude-sonnet-5/i, { entrada: 2, saida: 10, cacheLido: 0.2 }],
  [/claude-sonnet-4/i, { entrada: 3, saida: 15, cacheLido: 0.3 }],
  [/claude-haiku-5/i, { entrada: 0.1, saida: 0.5, cacheLido: 0.01 }],
  [/claude-haiku-4/i, { entrada: 1, saida: 5, cacheLido: 0.1 }],
];

export function precoClaude(modelo: string): PrecoClaude | null {
  for (const [padrao, preco] of PRECOS) {
    if (padrao.test(modelo)) return preco;
  }
  return null;
}

/** Guardar no cache custa um quarto a mais que a entrada comum. */
export function custoClaude(
  modelo: string,
  uso: { entrada: number; saida: number; cacheLeitura: number; cacheEscrita: number },
): number {
  const preco = precoClaude(modelo);
  if (!preco) return 0;
  return (
    (uso.entrada * preco.entrada +
      uso.cacheEscrita * preco.entrada * 1.25 +
      uso.cacheLeitura * preco.cacheLido +
      uso.saida * preco.saida) /
    1_000_000
  );
}
