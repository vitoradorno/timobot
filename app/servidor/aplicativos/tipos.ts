import type { GuiaAplicativo } from "../../compartilhado/aplicativos.ts";
import type { Conector } from "../../compartilhado/tipos.ts";

export type ModoEntrada = "oauth" | "oauth_cliente" | "chave" | "aberto" | "ponte";

export interface FerramentaExterna {
  nome: string;
  titulo?: string;
  descricao: string;
  esquema: Record<string, unknown>;
  somenteLeitura?: boolean;
  destrutiva?: boolean;
}

export interface FerramentaResumo {
  nome: string;
  rotulo: string;
  descricao: string;
  tipo: "ver" | "mexer";
}

export interface ConectorDetalhado extends Conector, GuiaAplicativo {
  conta?: string | null;
  aviso?: string | null;
  ferramentas?: FerramentaResumo[];
  totalFerramentas?: number;
  modoEntrada?: ModoEntrada;
  pontes?: string[];
  autenticado?: boolean;
}

export interface RegistroConectorMcp {
  id: string;
  nome: string;
  descricao: string;
  categoria: Conector["categoria"];
  endereco: string;
  marca: string | null;
  estado: Conector["estado"];
  aviso: string | null;
  ferramentas: FerramentaExterna[];
  criadoEm: string;
}

export interface SegredoAcesso {
  tipo: "oauth" | "chave" | "nenhum";
  accessToken?: string;
  refreshToken?: string;
  tokenType?: string;
  scope?: string;
  clientId?: string;
  clientSecret?: string;
  tokenEndpoint?: string;
  authorizationEndpoint?: string;
  resource?: string;
  cabecalhoNome?: string;
  cabecalhoValor?: string;
}

export interface RegistroAcesso {
  conectorId: string;
  conta: string;
  segredo: SegredoAcesso;
  expiraEm: string | null;
  atualizadoEm: string;
}

export interface ResultadoDescoberta {
  endereco: string;
  nomeSugerido: string;
  modo: Exclude<ModoEntrada, "ponte">;
  servidor?: { nome: string; versao?: string };
  totalFerramentas?: number;
  suportaRegistroDinamico?: boolean;
  aviso?: string;
}
