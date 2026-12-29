export const PODE_ENTRAR: RegExp[];
export const NUNCA_ENTRA: RegExp[];
export function arquivosDe(pasta: string, base?: string): string[];
export function conferirConteudo(arquivos: string[]): void;
export function ajustarCaminhos(texto: string): string;
export function fecharDependencias(trava: { packages: Record<string, unknown> }, nomes: string[], instalado?: (chave: string) => boolean): string[];
export function conferenciaDe(pasta: string): string;
export function montar(saida: string, opcoes?: { interfacePronta?: string }): { versao: string };
export function empacotar(destino: string, opcoes?: { interfacePronta?: string }): { tgz: string; soma: string; versao: string };
