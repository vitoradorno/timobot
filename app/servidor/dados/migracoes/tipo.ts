import type { DatabaseSync } from "node:sqlite";

export interface Migracao {
  versao: number;
  sql: string;
  /** o que o SQL não sabe fazer, na mesma transação e logo depois dele */
  depois?: (db: DatabaseSync) => void;
}
