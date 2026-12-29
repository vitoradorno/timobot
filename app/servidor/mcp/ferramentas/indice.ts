import type { FerramentaMcp } from "../tipos.ts";
import { BOTS } from "./bots.ts";
import { COMPUTADOR } from "./computador.ts";
import { AVISOS, PERGUNTAS } from "./conversa.ts";
import { DOCUMENTOS } from "./documentos.ts";
import { HABILIDADES, MEMORIAS } from "./memoria.ts";
import { PAGINAS } from "./paginas.ts";
import { PERMISSAO } from "./permissao.ts";
import { ROTINAS } from "./rotinas.ts";

/** A ordem daqui é a que a IA vê. */
export const FERRAMENTAS: FerramentaMcp[] = [
  ...PERGUNTAS,
  ...ROTINAS,
  ...MEMORIAS,
  ...PAGINAS,
  ...DOCUMENTOS,
  ...HABILIDADES,
  ...BOTS,
  ...AVISOS,
  ...PERMISSAO,
  ...COMPUTADOR,
];
