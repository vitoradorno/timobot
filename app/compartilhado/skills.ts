/** Skills: passo a passo que ensina o bot a fazer algo do seu jeito. Uma lista só para o espaço, com liga e desliga por bot. */

export type OrigemDaSkill = "bot" | "voce" | "modelo" | "importada";

export interface Skill {
  id: string;
  /** o que se digita depois da barra na conversa: "relatorio-mensal" */
  apelido: string;
  nome: string;
  /** quando usar, em uma ou duas frases; é por ela que o bot decide abrir a skill */
  descricao: string;
  origem: OrigemDaSkill;
  /** quem criou ou recebeu primeiro */
  botId: string | null;
  /** ligada em todos os bots, inclusive nos que ainda vão nascer */
  todos: boolean;
  /** bots em que ela está ligada agora, já contando `todos` e quem foi desligado à mão */
  bots: string[];
  /** só entra quando a pessoa chama pela barra; o bot não abre sozinho */
  soManual: boolean;
  /** endereço de onde veio, quando foi importada */
  fonte: string | null;
  /** quantos arquivos de apoio vieram junto (modelos, scripts, exemplos) */
  arquivos: number;
  usos: number;
  usadaEm: string | null;
  criadaEm: string;
  atualizadaEm: string | null;
}

export interface SkillAberta extends Skill {
  /** passo a passo em Markdown */
  conteudo: string;
  /** caminhos dos arquivos de apoio, a partir da pasta da skill */
  apoio: Array<{ caminho: string; tamanho: number }>;
}

/** O que o menu da barra e a página do bot mostram. */
export interface SkillDoBot {
  id: string;
  apelido: string;
  nome: string;
  descricao: string;
  ligada: boolean;
}
