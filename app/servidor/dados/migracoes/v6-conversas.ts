import type { Migracao } from "./tipo.ts";

/** Várias conversas com o mesmo bot. A principal continua sendo o próprio bot, com o id dele, e não tem linha aqui. */
export const CONVERSAS: Migracao = {
  versao: 6,
  sql: `
    CREATE TABLE conversas (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
      titulo TEXT NOT NULL DEFAULT '',
      titulo_manual INTEGER NOT NULL DEFAULT 0,
      fixada INTEGER NOT NULL DEFAULT 0,
      arquivada_em TEXT,
      nao_lidas INTEGER NOT NULL DEFAULT 0,
      rascunho TEXT NOT NULL DEFAULT '',
      criada_por TEXT,
      criada_em TEXT NOT NULL
    );
    CREATE INDEX idx_conversas_bot ON conversas (bot_id, arquivada_em, criada_em);

    -- A pessoa escreveu com o bot no meio da tarefa: "entregue" a ele ou já "lida".
    ALTER TABLE mensagens ADD COLUMN no_meio TEXT;
  `,
};
