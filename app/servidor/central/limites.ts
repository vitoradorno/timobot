import { isIPv6 } from "node:net";
import { ErroDaCentral, fusoDaTela } from "./comum.ts";

interface Registro {
  erros: number;
  /** até quando esperar; 0 quando ainda pode tentar */
  ate: number;
  desde: number;
  ultimo: number;
}

interface Alvo {
  chave: string;
  limite: number;
  /** quando a contagem volta ao zero: um tempo depois do último erro, ou do primeiro */
  esqueceDesde: "ultimo" | "desde";
}

const MINUTO = 60_000;
const ESPERA_MAXIMA = 30 * MINUTO;
const ESQUECE_EM = 60 * MINUTO;
const MAXIMO_DE_REGISTROS = 20_000;

/** Quem erra de um lugar só tranca a conta para aquele lugar, e não para o dono dela em outro aparelho. */
export const ERROS_POR_CONTA_E_ENDERECO = 5;
export const ERROS_POR_ENDERECO = 20;
/** Ataque espalhado em muitos endereços. Aqui a espera vale para todos, por isso o teto é alto e se conta por hora. */
export const ERROS_POR_CONTA = 25;

export interface Tentativa {
  /** Acertou: este lugar volta ao zero na conta, e o pedido deixa de contar nos outros limites. */
  acertou(): void;
}

/**
 * Tentativas erradas, só na memória. Cada tentativa já entra como erro antes de a senha ser conferida: se só contasse
 * depois, cem pedidos ao mesmo tempo passariam todos.
 */
export class Limites {
  private readonly registros = new Map<string, Registro>();

  constructor(private readonly agora: () => number = Date.now) {}

  tentar(conta: string, endereco: string): Tentativa {
    const rede = redeDe(endereco);
    const daqui: Alvo = { chave: `daqui:${rede}:${conta}`, limite: ERROS_POR_CONTA_E_ENDERECO, esqueceDesde: "ultimo" };
    const gerais: Alvo[] = [
      { chave: `endereco:${rede}`, limite: ERROS_POR_ENDERECO, esqueceDesde: "ultimo" },
      // Contada desde o último erro, uma pessoa insistente chegaria ao teto em um dia e trancaria o dono.
      { chave: `conta:${conta}`, limite: ERROS_POR_CONTA, esqueceDesde: "desde" },
    ];
    const alvos = [daqui, ...gerais];
    const agora = this.agora();
    const ate = Math.max(...alvos.map((a) => this.ler(a)?.ate ?? 0));
    if (ate > agora) throw esperar(ate, agora);

    for (const alvo of alvos) {
      const antes = this.ler(alvo);
      const erros = (antes?.erros ?? 0) + 1;
      const passou = erros - alvo.limite;
      const espera = passou < 0 ? 0 : Math.min(MINUTO * 2 ** passou, ESPERA_MAXIMA);
      this.registros.set(alvo.chave, { erros, ate: espera ? agora + espera : 0, desde: antes?.desde ?? agora, ultimo: agora });
    }
    this.enxugar();

    return {
      acertou: () => {
        this.registros.delete(daqui.chave);
        for (const { chave, limite } of gerais) {
          const registro = this.registros.get(chave);
          if (!registro) continue;
          registro.erros--;
          if (registro.erros < limite) registro.ate = 0;
        }
      },
    };
  }

  private ler({ chave, esqueceDesde }: Alvo): Registro | undefined {
    const registro = this.registros.get(chave);
    const agora = this.agora();
    if (registro && registro.ate <= agora && agora - registro[esqueceDesde] > ESQUECE_EM) {
      this.registros.delete(chave);
      return undefined;
    }
    return registro;
  }

  /** Quem inventa um e-mail por pedido não pode encher a memória. O mais antigo sai primeiro. */
  private enxugar(): void {
    for (const chave of this.registros.keys()) {
      if (this.registros.size <= MAXIMO_DE_REGISTROS) return;
      this.registros.delete(chave);
    }
  }
}

/** De quem é o endereço. Em IPv6 cada casa recebe um /64 inteiro, e um aparelho troca de endereço quando quer. */
export function redeDe(endereco: string): string {
  // Alguns proxies mandam a porta junto, e a porta muda a cada pedido.
  const semPorta = /^\[(.+)\](?::\d+)?$/.exec(endereco)?.[1] ?? /^(\d+(?:\.\d+){3}):\d+$/.exec(endereco)?.[1] ?? endereco;
  const limpo = semPorta.split("%")[0].toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
  if (!isIPv6(limpo)) return limpo;
  const [antes, depois] = limpo.split("::").map((lado) => (lado ? lado.split(":") : []));
  const tamanho = (grupos: string[]) => grupos.length + (grupos.at(-1)?.includes(".") ? 1 : 0);
  const zeros = depois ? Array<string>(8 - tamanho(antes) - tamanho(depois)).fill("0") : [];
  const comeco = [...antes, ...zeros, ...(depois ?? [])].slice(0, 4);
  return `${comeco.map((g) => Number.parseInt(g, 16).toString(16)).join(":")}::/64`;
}

function esperar(ate: number, agora: number): ErroDaCentral {
  const minutos = Math.ceil((ate - agora) / MINUTO);
  const hora = new Intl.DateTimeFormat("pt-BR", { timeZone: fusoDaTela(), hour: "2-digit", minute: "2-digit" }).format(new Date(ate));
  return new ErroDaCentral(
    429,
    `Foram muitas tentativas. Tente de novo às ${hora}, daqui a ${minutos === 1 ? "1 minuto" : `${minutos} minutos`}.`,
    { voltaEm: new Date(ate).toISOString() },
  );
}
